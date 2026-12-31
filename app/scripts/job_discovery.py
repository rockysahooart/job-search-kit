#!/usr/bin/env python3
"""Job discovery: read public, candidate-facing job-board APIs and store matching postings.

Sources are the posting APIs that Greenhouse, Lever and Ashby publish so companies can
embed their job boards. No login, no scraping of rendered pages, one request per board,
a pause between boards, and a plain User-Agent. Nothing here applies to a job.

Usage:
  python3 job_discovery.py run [--board TOKEN ...] [--dry-run] [--trigger manual|schedule] [--max-minutes N]
  python3 job_discovery.py feed [--limit N]        # top open postings
  python3 job_discovery.py runs                     # recent discovery runs

Every stored posting keeps its source URL, the time it was fetched, and a match rationale
(which title phrase, location and domain keywords matched). Dedup:
  1. same URL -> same posting (refresh last_seen_at)
  2. same company + normalized title + requisition id -> same posting
  3. same company + normalized title already found on another board -> skipped, noted
Postings that disappear from a board that fetched successfully are marked closed.
"""
import argparse
import html
import http.client
import json
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

import cwlib

CONFIG = cwlib.ROOT / "config" / "discovery.json"
UA = "job-search-discovery/1.0 (personal job search; low volume)"
PAUSE_S = 1.0
FEED = {"greenhouse": "greenhouse_boards", "lever": "lever_postings", "ashby": "ashby_postings"}


# --------------------------------------------------------------------------- fetch
def fetch_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=25) as r:
        return json.loads(r.read().decode("utf-8"))


def strip_html(s):
    s = html.unescape(s or "")
    s = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", s, flags=re.S | re.I)
    s = re.sub(r"<[^>]+>", " ", s)
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


def ms_date(ms):
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).date().isoformat() if ms else None


def board_jobs(board):
    """Return (public board URL, [normalized job dicts]) for one board."""
    ats, tok = board["ats"], board["token"]
    if ats == "greenhouse":
        page = f"https://boards.greenhouse.io/{tok}"
        data = fetch_json(f"https://boards-api.greenhouse.io/v1/boards/{tok}/jobs?content=true")
        jobs = [{
            "id": str(j["id"]), "title": j.get("title", ""),
            "location": (j.get("location") or {}).get("name"),
            "url": j.get("absolute_url"), "posted": (j.get("first_published") or j.get("updated_at") or "")[:10] or None,
            "work_mode": None, "text": strip_html(j.get("content")),
            "req": j.get("requisition_id") or str(j["id"]),
        } for j in data.get("jobs", [])]
    elif ats == "lever":
        page = f"https://jobs.lever.co/{tok}"
        data = fetch_json(f"https://api.lever.co/v0/postings/{tok}?mode=json")
        jobs = []
        for j in data:
            cat = j.get("categories") or {}
            locs = cat.get("allLocations") or [cat.get("location")]
            wt = (j.get("workplaceType") or "").lower()
            jobs.append({
                "id": j["id"], "title": j.get("text", ""), "location": "; ".join(l for l in locs if l) or None,
                "url": j.get("hostedUrl"), "posted": ms_date(j.get("createdAt")),
                "work_mode": {"remote": "remote", "hybrid": "hybrid", "on-site": "onsite", "onsite": "onsite"}.get(wt),
                "text": " ".join([j.get("descriptionPlain") or "", j.get("additionalPlain") or "",
                                  " ".join(strip_html(x.get("content")) for x in j.get("lists") or [])]),
                "req": j["id"],
                "salary": j.get("salaryRange"),
            })
    elif ats == "ashby":
        page = f"https://jobs.ashbyhq.com/{tok}"
        data = fetch_json(f"https://api.ashbyhq.com/posting-api/job-board/{tok}?includeCompensation=true")
        jobs = []
        for j in data.get("jobs", []):
            if j.get("isListed") is False:
                continue
            locs = [j.get("location")] + [s.get("location") for s in j.get("secondaryLocations") or []]
            wt = (j.get("workplaceType") or "").lower()
            jobs.append({
                "id": j["id"], "title": j.get("title", ""), "location": "; ".join(l for l in locs if l) or None,
                "url": j.get("jobUrl"), "posted": (j.get("publishedAt") or "")[:10] or None,
                # workplaceType is authoritative; isRemote is also true for some hybrid roles.
                "work_mode": {"remote": "remote", "hybrid": "hybrid", "onsite": "onsite"}.get(wt)
                             or ("remote" if j.get("isRemote") else None),
                "text": j.get("descriptionPlain") or strip_html(j.get("descriptionHtml")),
                "req": j["id"],
            })
    else:
        raise ValueError(f"unsupported ats {ats!r}")
    return page, jobs


# --------------------------------------------------------------------------- match
def kw_hit(text, kw):
    kw = kw.lower()
    if len(kw) <= 4 and re.fullmatch(r"[a-z]+", kw):        # ai, api, cli, sdk, b2b: whole word only
        return re.search(rf"\b{re.escape(kw)}\b", text) is not None
    return kw in text


def place_hit(text, place):
    """Whole words only, so 'india' is not found in Indiana, nor 'mexico' in New Mexico."""
    return re.search(rf"(?<![a-z])(?<!new ){re.escape(place)}(?![a-z])", text) is not None


# Short names and regions that include a country, so someone who lives there still sees those jobs.
ALSO = {
    "australia": ["au", "anz", "apac"], "new zealand": ["nz", "anz", "apac"], "india": ["apac"], "singapore": ["apac"], "japan": ["apac"],
    "united kingdom": ["uk", "emea", "europe"], "canada": ["amer"], "united states": ["amer"],
    **{c: ["eu", "emea", "europe"] for c in ("ireland", "germany", "france", "spain", "portugal", "netherlands", "italy", "poland", "austria",
                                              "sweden", "denmark", "finland", "romania", "greece", "hungary", "estonia")},
}


WORDNUM = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10}
YEARS = r"\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s*\+?\s*(?:\(\d+\)\s*)?(?:(?:-|–|to)\s*\d{1,2}\s*\+?\s*)?years?\b"
YEARS_RE = re.compile(YEARS + r"([^.;\n]{0,80})", re.I)
# The other way round: "support experience (3+ years)" or "Experience: at least 3 years".
YEARS_AFTER_RE = re.compile(r"\bexperience\b[^.;:(\n]{0,40}[(:]\s*(?:at least |a? ?minimum (?:of )?|min\.? )?" + YEARS, re.I)


def years_required(text):
    """Lowest bar a posting sets for years of experience, or None. Takes the largest stated minimum
    whose phrase mentions experience, so '2+ years with SQL ... 5+ years of experience in analytics' reads 5."""
    best = None
    stated = [m for m in YEARS_RE.finditer(text or "") if re.search(r"experience|\bas an?\b|\bworking\b", m.group(2).lower())]
    for m in stated + list(YEARS_AFTER_RE.finditer(text or "")):
        n = WORDNUM.get(m.group(1).lower()) or int(m.group(1)) if not m.group(1).isdigit() else int(m.group(1))
        if 1 <= n <= 12:
            best = n if best is None else max(best, n)
    return best


def load_config():
    """Boards from config/discovery.json, everything about the user from config/settings.json."""
    cfg, me = json.loads(CONFIG.read_text(encoding="utf-8-sig")), cwlib.settings()
    rules = me.get("search") or {}
    mine = [t.lower() for t in (rules.get("country_terms") or []) + (rules.get("home_terms") or [])]
    mine += [a for t in mine + [(me.get("country") or "").lower()] for a in ALSO.get(t, [])]
    if not me.get("titles"):
        sys.exit("config/settings.json has no job titles to look for")
    return {"boards": cfg["boards"], "titles": [t.lower() for t in me["titles"]], "city": me.get("city") or "home",
            "home": [t.lower() for t in rules.get("home_terms") or [me.get("city", "")] if t],
            "country": [t.lower() for t in rules.get("country_terms") or [me.get("country", "")] if t],
            "elsewhere": [p for p in cfg["places"] if p not in mine], **rules}


def match(job, cfg):
    """Return (rationale, score) if the job matches, else None."""
    title = job["title"].lower()
    inc = next((t for t in cfg["titles"] if t in title), None)
    if not inc or any(kw_hit(title, t.strip()) for t in cfg.get("titles_exclude", []) if t.strip()):
        return None
    if job.get("posted") and cfg.get("max_age_days"):
        try:
            age = (datetime.now(timezone.utc).date() - datetime.fromisoformat(job["posted"]).date()).days
            if age > cfg["max_age_days"]:
                return None
        except ValueError:
            pass
    yrs = years_required(job.get("text"))
    if yrs is not None and yrs > (cfg.get("max_years_required") or 99):
        return None

    loc = (job.get("location") or "").lower()
    parts = [x.strip(" .()") for x in re.split(r"[;|/]", loc) if x.strip()]
    home = any(t in loc for t in cfg["home"])
    remote = job.get("work_mode") == "remote" or "remote" in loc
    hybrid = job.get("work_mode") == "hybrid" or "hybrid" in loc
    in_country = any(re.search(rf"(?<![a-z]){re.escape(t)}(?![a-z])", loc) for t in cfg["country"])
    country_only = any(x in cfg["country"] for x in parts)
    # Some postings name their region only in the title, such as "Support Engineer (APAC)".
    elsewhere = any(place_hit(f"{loc} | {title}", r) for r in cfg["elsewhere"]) and not in_country
    if home:
        loc_reason = f"near {cfg['city']}"
    elif remote and cfg.get("accept_remote", True) and not elsewhere:
        loc_reason = "remote" if in_country else "remote (region not stated)"
    elif country_only and not elsewhere:
        loc_reason = "country-wide listing"
    elif not loc:
        loc_reason = "location not stated"
    elif hybrid and cfg.get("accept_hybrid_in_country") and not elsewhere:
        loc_reason = "hybrid"
    else:
        return None                     # on-site somewhere else, or remote limited to another region

    body = (job["title"] + " " + (job.get("text") or "")).lower()
    signals = {}
    for name, kws in (cfg.get("signals") or {}).items():
        hits = [k for k in kws if kw_hit(body, k)]
        if hits:
            signals[name] = hits[:6]

    score = 2.5 + (0.5 if home else 0.4 if remote else 0)
    score += min(1.6, 0.25 * sum(len(h) for h in signals.values()))
    if re.search(r"\b(senior|sr\.?|lead)\b", title) and yrs is None:
        score -= 0.4                    # a senior title with no stated years is a less certain fit
    if yrs is not None and yrs <= 2:
        score += 0.4
    if re.search(r"\b(contract|temporary)\b", title):
        score -= 0.3
    return {
        "title_phrase": inc, "location": loc_reason, "home": home, "remote": remote, "signals": signals,
        "score_basis": "2.5 title + location + 0.25 per keyword (max 1.6) - 0.4 senior title without years + 0.4 for 2 years or less",
        "years_required": yrs, "inferred": True,
    }, round(max(0, min(5, score)), 1)


# --------------------------------------------------------------------------- store
UPSERT_SQL = """
set search_path = career, extensions;
with src as (
  select * from jsonb_to_recordset({payload}::jsonb) as x(
    company text, board text, ats text, feed text, page text, url text, title text, location text,
    work_mode text, req text, posted date, jd text, salary_min int, salary_max int,
    rationale jsonb, score numeric)
), comp as (
  select s.*, career.upsert_company(s.company, 'verified', 'job_board', s.page, 'public job board', null) as cid
    from src s
), upd as (
  update job_postings p
     set last_seen_at = now(), fetched_at = now(), posting_status = 'open',
         title = c.title, location = c.location, work_mode = coalesce(c.work_mode, p.work_mode),
         jd_text = c.jd, fit_score = c.score, match_rationale = c.rationale, updated_at = now()
    from comp c
   where p.url = c.url or (p.company_id = c.cid and p.title_norm = career.norm_role(c.title)
                           and p.external_job_id = c.req)
  returning p.url
), dup as (
  select c.* from comp c
   where c.url not in (select url from upd)
     and exists (select 1 from job_postings p where p.company_id = c.cid
                   and p.title_norm = career.norm_role(c.title)
                   and coalesce(p.board, '') <> c.board and p.posting_status = 'open')
), ins as (
  insert into job_postings (company_id, title, location, work_mode, url, external_job_id, source_id,
                            salary_min, salary_max, jd_text, posted_at, discovered_at, fetched_at, last_seen_at,
                            posting_status, fit_score, fit_notes, verification, source_kind, source_ref,
                            evidence, field_provenance, feed_code, board, match_rationale)
  select c.cid, c.title, c.location, coalesce(c.work_mode, 'unknown'), c.url, c.req,
         (select id from application_sources where name ilike c.ats || '%' limit 1),
         c.salary_min, c.salary_max, c.jd, c.posted, now(), now(), now(),
         'open', c.score, 'fit score is inferred from keywords; see match_rationale', 'verified', 'job_board', c.url,
         'public ' || c.ats || ' job board API',
         jsonb_build_object('title', jsonb_build_object('v', 'verified', 'src', c.url),
                            'location', jsonb_build_object('v', 'verified', 'src', c.url),
                            'fit_score', jsonb_build_object('v', 'inferred', 'src', 'job_discovery.py')),
         c.feed, c.board, c.rationale
    from comp c
   where c.url not in (select url from upd) and c.url not in (select url from dup)
  on conflict do nothing
  returning id
)
select json_build_object('updated', (select count(*) from upd), 'inserted', (select count(*) from ins),
                         'cross_board_dupes', (select count(*) from dup));
"""


def store(rows):
    if not rows:
        return {"updated": 0, "inserted": 0, "cross_board_dupes": 0}
    out = cwlib.psql(UPSERT_SQL.replace("{payload}", cwlib.dollar(json.dumps(rows))), role="app", args=("-At",))
    return json.loads(out.strip().splitlines()[-1])


def close_missing(board_token, feed, seen_urls):
    """Close open postings from this board whose URL the board no longer lists."""
    seen = cwlib.dollar(json.dumps(seen_urls))
    sql = f"""
      update career.job_postings set posting_status = 'closed', updated_at = now()
       where board = {cwlib.dollar(board_token)} and feed_code = {cwlib.dollar(feed)} and posting_status = 'open'
         and url not in (select jsonb_array_elements_text({seen}::jsonb))
      returning id"""
    return len(cwlib.query_json(sql, "app"))


def retire_unmatched(board_token, feed, matched_urls):
    """Hide open, unassessed postings from this board that are still listed but no longer
    pass the filters (for example after title_exclude grows). Assessed postings are left alone."""
    keep = cwlib.dollar(json.dumps(matched_urls))
    sql = f"""
      update career.job_postings
         set dismissed = true, updated_at = now(),
             match_rationale = match_rationale || jsonb_build_object('filtered_out', now()::date::text)
       where board = {cwlib.dollar(board_token)} and feed_code = {cwlib.dollar(feed)}
         and posting_status = 'open' and not dismissed and assessed_at is null
         and url not in (select jsonb_array_elements_text({keep}::jsonb))
      returning id"""
    return len(cwlib.query_json(sql, "app"))


def open_index():
    """Open postings per (board, feed), loaded once per run so boards with nothing stored skip the
    close and hide queries (two database round trips each, most of a run's time once it reads 500+ boards)."""
    idx = {}
    for r in cwlib.query_json("""
      select board, feed_code, url, dismissed, assessed_at is not null as assessed
        from career.job_postings where posting_status = 'open' and board is not null""", "app"):
        idx.setdefault((r["board"], r["feed_code"]), []).append(r)
    return idx


def run(args):
    cfg = load_config()
    boards = [b for b in cfg["boards"] if b.get("token") and b["ats"] in FEED]
    if args.board:
        boards = [b for b in boards if b["token"] in args.board]

    deadline = time.monotonic() + args.max_minutes * 60
    run_id = None
    if not args.dry_run:
        cwlib.psql("update career.job_feed_sources set enabled = true where code in "
                   "('greenhouse_boards','lever_postings','ashby_postings') and not enabled;", role="app")
        # A run still 'running' after two hours was killed (timeout or crash): record it as failed.
        cwlib.psql("update career.job_discovery_runs set status = 'failed', finished_at = now(), "
                   "errors = errors || '[{\"error\": \"abandoned: never finished\"}]'::jsonb "
                   "where status = 'running' and started_at < now() - interval '2 hours';", role="app")
        run_id = cwlib.query_json(
            f"insert into career.job_discovery_runs (trigger) values ({cwlib.dollar(args.trigger)}) returning id",
            "app")[0]["id"]

    tot = {"boards_ok": 0, "boards_failed": 0, "jobs_seen": 0, "jobs_matched": 0, "jobs_new": 0,
           "jobs_updated": 0, "jobs_closed": 0, "cross_board_dupes": 0, "filtered_out": 0}
    errors, top = [], []
    feeds_ok = set()
    crashed = False
    try:
        _fetch_and_store(args, cfg, boards, deadline, tot, errors, top, feeds_ok)
    except Exception as e:  # noqa: BLE001  any crash still closes the run row as failed
        crashed = True
        errors.append({"error": f"{type(e).__name__}: {str(e)[:300]}"})

    status = ("failed" if crashed or (boards and not tot["boards_ok"])
              else "partial" if errors else "succeeded")
    if not args.dry_run:
        cwlib.psql(f"""
          update career.job_discovery_runs set finished_at = now(), status = '{status}',
                 boards_ok = {tot['boards_ok']}, boards_failed = {tot['boards_failed']},
                 jobs_seen = {tot['jobs_seen']}, jobs_matched = {tot['jobs_matched']},
                 jobs_new = {tot['jobs_new']}, jobs_updated = {tot['jobs_updated']},
                 jobs_closed = {tot['jobs_closed']},
                 errors = {cwlib.dollar(json.dumps(errors))}::jsonb
           where id = {int(run_id)};
          update career.job_feed_sources set last_fetched_at = now(), last_status = '{status}'
           where code in ({",".join(cwlib.dollar(f) for f in feeds_ok) or "null"});""", role="app")
    print(json.dumps({"run_id": run_id, "status": status, **tot, "errors": errors}, indent=2))
    top.sort(reverse=True)
    print("\nTop matches this run:")
    for s, c, t, l in top[:15]:
        print(f"  {s:>3}  {c} — {t} ({l})")
    summary = (f"run {run_id} {status}: added {tot['jobs_new']}, updated {tot['jobs_updated']}, "
               f"closed {tot['jobs_closed']}, hidden {tot['filtered_out']}, "
               f"matched {tot['jobs_matched']} of {tot['jobs_seen']} postings, "
               f"boards {tot['boards_ok']} ok / {tot['boards_failed']} failed")
    print("\nSUMMARY " + summary)
    return 1 if status == "failed" else 0


def _fetch_and_store(args, cfg, boards, deadline, tot, errors, top, feeds_ok):
    idx = None if args.dry_run else open_index()
    for i, b in enumerate(boards):
        if time.monotonic() > deadline:
            errors.append({"error": f"stopped after {args.max_minutes} min; {len(boards) - i} boards not fetched"})
            break
        if i:
            time.sleep(PAUSE_S)
        try:
            page, jobs = board_jobs(b)
        # OSError covers socket.timeout, which is not a TimeoutError before Python 3.10,
        # and connection resets; HTTPException covers truncated responses. One slow board must not end the run.
        except (urllib.error.URLError, urllib.error.HTTPError, ValueError, json.JSONDecodeError, TimeoutError,
                OSError, http.client.HTTPException) as e:
            code = getattr(e, "code", None)
            errors.append({"company": b["company"], "ats": b["ats"], "token": b["token"],
                           "error": f"HTTP {code}" if code else str(e)[:200]})
            tot["boards_failed"] += 1
            continue
        tot["boards_ok"] += 1
        feeds_ok.add(FEED[b["ats"]])
        tot["jobs_seen"] += len(jobs)
        rows = []
        for j in jobs:
            m = match(j, cfg)
            if not m or not j.get("url"):
                continue
            rationale, score = m
            sal = j.get("salary") or {}
            rows.append({
                "company": b["company"], "board": b["token"], "ats": b["ats"], "feed": FEED[b["ats"]],
                "page": page, "url": j["url"], "title": j["title"].strip(), "location": j.get("location"),
                "work_mode": j.get("work_mode"), "req": j.get("req"), "posted": j.get("posted"),
                "jd": (j.get("text") or "")[:20000], "salary_min": sal.get("min"), "salary_max": sal.get("max"),
                "rationale": rationale, "score": score,
            })
        tot["jobs_matched"] += len(rows)
        top += [(r["score"], r["company"], r["title"], r["location"]) for r in rows]
        if args.dry_run:
            continue
        res = store(rows)
        tot["jobs_new"] += res["inserted"]
        tot["jobs_updated"] += res["updated"]
        tot["cross_board_dupes"] += res["cross_board_dupes"]
        matched = [r["url"] for r in rows]
        seen = [j["url"] for j in jobs if j.get("url")]
        known = idx.get((b["token"], FEED[b["ats"]]), [])
        matched_set, seen_set = set(matched), set(seen)
        # With no matches, store() wrote nothing, so the board's open postings are exactly `known`:
        # query only when one of them would be hidden or closed. With matches, always query (as before).
        if rows or any(not k["dismissed"] and not k["assessed"] and k["url"] not in matched_set for k in known):
            tot["filtered_out"] += retire_unmatched(b["token"], FEED[b["ats"]], matched)
        if rows or any(k["url"] not in seen_set for k in known):
            tot["jobs_closed"] += close_missing(b["token"], FEED[b["ats"]], seen)


def feed(args):
    rows = cwlib.query_json(f"""
      select fit_score as score, company, title, location, already_applied as applied, url
        from career.v_job_feed where posting_status = 'open' limit {int(args.limit)}""")
    print(cwlib.table(rows, maxw=60))


def runs(_):
    print(cwlib.table(cwlib.query_json("""
      select id, trigger, status, started_at::timestamp(0) as started, boards_ok, boards_failed,
             jobs_seen, jobs_matched, jobs_new, jobs_updated, jobs_closed from career.job_discovery_runs
       order by id desc limit 10""")))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run")
    r.add_argument("--board", nargs="+", action="extend", help="board tokens; space-separated or repeated")
    r.add_argument("--dry-run", action="store_true")
    r.add_argument("--trigger", default="manual", choices=["manual", "schedule"])
    r.add_argument("--max-minutes", type=float, default=20,
                   help="stop fetching new boards after this long (default 20); unfetched boards are left unchanged")
    f = sub.add_parser("feed")
    f.add_argument("--limit", default=25)
    sub.add_parser("runs")
    a = ap.parse_args()
    return {"run": run, "feed": feed, "runs": runs}[a.cmd](a)


if __name__ == "__main__":
    sys.exit(main())
