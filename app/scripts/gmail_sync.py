#!/usr/bin/env python3
"""Gmail -> database sync. READ-ONLY with respect to Gmail.

Only the agent can reach Gmail, through whatever Gmail tool it has, so a sync is
a three-step loop that the agent runs (see docs/gmail-sync.md):

  1. start   python3 scripts/gmail_sync.py start [--mode incremental|backfill] [--after Y/M/D] [--before Y/M/D]
             -> opens a run, prints the run id and the exact Gmail queries
  2. fetch   the agent runs those searches, reads the messages and
             writes one JSON object per message to data/gmail/inbox/run-<id>-*.jsonl
             (format: docs/gmail-extraction-format.md)
  3. ingest  python3 scripts/gmail_sync.py ingest --run <id> FILE...
     finish  python3 scripts/gmail_sync.py finish --run <id>
             -> idempotent upserts, then the cursor moves forward

Other commands: status, validate FILE..., replay FILE... (re-ingest saved files
into a new run, used to prove idempotency).
"""
import argparse, glob, html, json, re, sys
from datetime import datetime, timedelta, timezone
from cwlib import dollar, psql, query_json, settings, table

CLASSIFIER = "rule:v1"
ATS_DOMAINS = ("myworkday.com", "greenhouse.io", "greenhouse-mail.io", "lever.co", "hire.lever.co", "ashbyhq.com",
               "icims.com", "smartrecruiters.com", "successfactors.com", "taleo.net", "jobvite.com",
               "governmentjobs.com", "workablemail.com", "bamboohr.com", "applytojob.com", "oraclecloud.com",
               "ultipro.com", "paylocity.com", "dayforcehcm.com", "breezy.hr", "rippling.com", "jazzhr.com",
               "recruitee.com", "teamtailor.com", "eightfold.ai", "avature.net", "phenompeople.com")
ATS_OR = " OR ".join(ATS_DOMAINS[:16])
BASE_QUERIES = [
    # candidacy mail from applicant tracking systems
    f"from:({ATS_OR})",
    # candidacy mail from anyone, by subject
    'subject:(applying OR application OR applied OR candidacy OR interview OR "next steps" OR assessment '
    'OR "your interest" OR "offer letter")',
]
CLASSES = {"application_confirmation", "rejection", "interview_invite", "recruiter_screen", "assessment", "offer",
           "status_update", "incomplete_application", "recruiter_outreach", "withdrawal", "job_alert", "unrelated",
           "needs_review"}

RULES = [  # first match wins; applied to subject + snippet + excerpt
    ("offer", r"\b(offer letter|pleased to (extend|offer)|extend(ing)? (you )?an offer)\b"),
    ("rejection", r"(unfortunately|not (to )?(be )?mov(e|ing) forward|other candidates|decided to (move|pursue|proceed)"
                  r"|not been selected|no longer (being )?consider|regret to inform|position has been filled"
                  r"|will not be (moving|proceeding)|not selected)"),
    ("assessment", r"\b(assessment|take[- ]home|(design|case|coding|writing) (exercise|challenge|study)|hackerrank|codility|questionnaire)\b"),
    ("interview_invite", r"\b(interview|schedule (a|your) (call|time|conversation)|your availability|phone screen"
                         r"|meet (with )?the team|calendly)\b"),
    ("incomplete_application", r"(incomplete (job )?application|finish your application|complete your application)"),
    ("application_confirmation", r"(thank(s| you) for (applying|your application|submitting)|application (has been )?"
                                 r"(received|submitted)|we('ve| have) received your application|your application was sent"
                                 r"|successfully (applied|submitted))"),
    ("job_alert", r"(job alert|jobs? for you|recommended jobs|new jobs|is hiring|similar jobs|jobs you may)"),
]


def mailbox():
    mb = settings().get("gmail_mailbox")
    if not mb:
        sys.exit('config/settings.json needs "gmail_mailbox", the address that receives application mail')
    return mb


def queries():
    """The base searches, plus recruiters writing about the roles the user wants (no job-board digests)."""
    titles = " OR ".join(f'"{t}"' for t in settings()["titles"][:12])
    return BASE_QUERIES + [
        f"subject:({titles}) -category:promotions -category:social "
        "-from:(linkedin.com OR indeed.com OR glassdoor.com OR ziprecruiter.com OR dice.com OR monster.com)"]


def ensure_state():
    mb = mailbox()
    psql(f"""insert into career.gmail_sync_state (mailbox, queries) values ({dollar(mb)}, {dollar(json.dumps(queries()))}::jsonb)
             on conflict (mailbox) do update set queries = excluded.queries;""", role="app")
    return query_json(f"select * from career.gmail_sync_state where mailbox = {dollar(mb)}")[0]


def cmd_start(a):
    st = ensure_state()
    after = a.after
    if a.mode == "incremental" and not after:
        if st["cursor_internal_ms"]:
            cur = datetime.fromtimestamp(st["cursor_internal_ms"] / 1000, tz=timezone.utc)
            after = (cur - timedelta(days=st["overlap_days"])).strftime("%Y/%m/%d")
        else:
            sys.exit("First sync: run `start --mode backfill --after YYYY-MM-DD` with the date the search began.")
    w_after = f"'{after.replace('/', '-')}'::date" if after else "null"
    w_before = f"'{a.before.replace('/', '-')}'::date" if a.before else "null"
    run = query_json(f"""insert into career.gmail_sync_runs (mailbox, mode, window_after, window_before)
        values ({dollar(mailbox())}, '{a.mode}', {w_after}, {w_before}) returning id""", role="app")[0]["id"]
    psql(f"update career.gmail_sync_state set last_run_id = {run} where mailbox = {dollar(mailbox())};", role="app")
    suffix = (f" after:{after}" if after else "") + (f" before:{a.before}" if a.before else "")
    searches = [q + suffix for q in queries()]
    # Replies to outreach emails (career.outreach) still waiting on an answer. Store any
    # reply found with its real classification; a trigger marks the outreach row replied.
    waiting = [r["contact"] for r in query_json(
        "select distinct contact from career.outreach where channel = 'email' and status in ('sent', 'no_reply') "
        "and contact like '%@%' order by 1", role="app")]
    if waiting:
        searches.append(f"from:({' OR '.join(waiting)}) -in:sent" + suffix)
    print(json.dumps({"run_id": run, "mode": a.mode, "queries": searches,
                      "write_to": f"data/gmail/inbox/run-{run}-<part>.jsonl"}, indent=2))


# ------------------------------------------------------------- normalize
def parse_from(rec):
    addr, name = rec.get("from_address"), rec.get("from_name")
    raw = rec.get("from") or rec.get("sender") or ""
    m = re.match(r'\s*"?([^"<]*)"?\s*<([^>]+)>', raw)
    if m:
        name = name or m.group(1).strip() or None
        addr = addr or m.group(2).strip()
    elif "@" in raw:
        addr = addr or raw.strip()
    return (addr or "").lower(), name


def internal_ms(rec):
    if rec.get("internal_ms"):
        return int(rec["internal_ms"])
    if rec.get("internalDate"):
        return int(rec["internalDate"])
    if rec.get("date"):
        return int(datetime.fromisoformat(rec["date"].replace("Z", "+00:00")).timestamp() * 1000)
    return int(rec["message_id"], 16) >> 20  # Gmail ids encode ms since epoch in the high bits


def contains(hay, needle):
    if not needle:
        return False
    norm = lambda s: re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()
    return norm(needle) in norm(hay)


def rule_classify(rec, addr):
    text = " ".join(filter(None, [rec.get("subject"), rec.get("snippet"), rec.get("excerpt")]))
    for cls, pat in RULES:
        if re.search(pat, text, re.I):
            return cls
    if addr.split("@")[-1].endswith(ATS_DOMAINS):
        return "status_update"
    return "needs_review"


def unescape(rec):
    for k in ("subject", "snippet", "excerpt", "company", "company_evidence", "role", "role_evidence", "from"):
        if isinstance(rec.get(k), str):
            rec[k] = html.unescape(rec[k]).replace("\u200c", "").replace("\u034f", "").strip()
    return rec


def normalize(rec):
    rec = unescape(dict(rec))
    addr, name = parse_from(rec)
    domain = addr.split("@")[-1] if "@" in addr else ""
    out = {
        "message_id": rec["message_id"], "thread_id": rec.get("thread_id") or rec["message_id"],
        "internal_ms": internal_ms(rec), "from_address": addr, "from_name": name,
        "subject": rec.get("subject"), "snippet": (rec.get("snippet") or "")[:500] or None,
        "label_ids": rec.get("label_ids") or rec.get("labelIds") or [], "view_url": rec.get("view_url") or rec.get("viewUrl"),
    }
    cls = rec.get("classification")
    out["classification"] = cls if cls in CLASSES else rule_classify(rec, addr)
    out["classifier"] = rec.get("classifier") or (CLASSIFIER if not cls else "agent:extract-v1")
    out["confidence"] = rec.get("confidence")
    # ATS tenant: acme@myworkday.com -> "acme"
    if domain.endswith(ATS_DOMAINS) and "@" in addr:
        local = addr.split("@")[0]
        if local not in ("noreply", "no-reply", "donotreply", "notifications", "notification", "jobs", "careers"):
            out["ats_tenant"] = rec.get("ats_tenant") or local
    company = rec.get("company") or (name if domain.endswith(ATS_DOMAINS) and name else None)
    source_text = " ".join(filter(None, [rec.get("subject"), rec.get("snippet"), rec.get("excerpt"), name]))
    if company:
        out["company"] = company
        # verified only when the name appears verbatim in the message itself
        out["company_v"] = "verified" if contains(source_text, company) else "inferred"
        out["company_evidence"] = rec.get("company_evidence") or (rec.get("subject") or "")[:200]
    if rec.get("role"):
        out["role"] = rec["role"]
        out["role_v"] = "verified" if contains(source_text, rec["role"]) else "inferred"
        out["role_evidence"] = rec.get("role_evidence")
    reply_to = re.search(r"[^\s<>\"]+@[^\s<>\"]+", rec.get("reply_to") or "")
    if reply_to:
        out["reply_to"] = reply_to.group(0).lower()
    if rec.get("replies_refused") is True:
        out["replies_refused"] = True
    for k in ("req_id", "interview", "assessment", "contact", "excerpt", "notes"):
        if rec.get(k):
            out[k] = rec[k]
    if out.get("excerpt"):
        out["excerpt"] = out["excerpt"][:600]
    return out


def load(files):
    recs, bad = {}, []
    for pattern in files:
        for f in sorted(glob.glob(pattern)):
            for i, line in enumerate(open(f), 1):
                line = line.strip()
                if not line:
                    continue
                try:
                    r = json.loads(line)
                    if not r.get("message_id"):
                        raise ValueError("message_id missing")
                    n = normalize(r)
                    recs[n["message_id"]] = n  # dedupe across files: last wins
                except Exception as e:
                    bad.append(f"{f}:{i}: {e}")
    return list(recs.values()), bad


def cmd_validate(a):
    recs, bad = load(a.files)
    by = {}
    for r in recs:
        by[r["classification"]] = by.get(r["classification"], 0) + 1
    print(json.dumps({"messages": len(recs), "by_class": by, "errors": bad[:20]}, indent=2))
    return 1 if bad else 0


def the_run(run):
    rows = query_json(f"select * from career.gmail_sync_runs where id = {int(run)}")
    if not rows:
        sys.exit(f"there is no sync run {run}; use the run_id that `start` printed")
    return rows[0]


def ingest(run, files):
    the_run(run)
    recs, bad = load(files)
    if bad:
        print("WARN unreadable lines:\n  " + "\n  ".join(bad[:20]), file=sys.stderr)
    total = {}
    for i in range(0, len(recs), 100):
        chunk = json.dumps(recs[i:i + 100])
        out = psql(f"select career.ingest_gmail_batch({dollar(chunk)}::jsonb, {run}, {dollar(mailbox())});",
                   role="app", args=("-At",))
        r = json.loads(out.strip())
        for k, v in r.items():
            total[k] = (total.get(k) or ([] if isinstance(v, list) else 0)) + v
    # where a reply would go (docs/rejection-replies.md)
    for r in recs:
        if r.get("reply_to") or r.get("replies_refused"):
            to = dollar(r["reply_to"]) if r.get("reply_to") else "null"
            psql(f"""update career.gmail_messages set reply_to = {to}, replies_refused = {str(bool(r.get("replies_refused"))).lower()}
                      where message_id = {dollar(r["message_id"])};""", role="app")
    return total


def cmd_ingest(a):
    print(json.dumps(ingest(a.run, a.files), indent=2))


def cmd_finish(a):
    run = the_run(a.run)
    status = a.status or ("partial" if run["errors"] else "succeeded")
    psql(f"update career.gmail_sync_runs set finished_at = now(), status = '{status}' where id = {a.run};", role="app")
    if status == "succeeded":
        mx = query_json(f"""select max(internal_at) as at, (array_agg(message_id order by internal_at desc))[1] as mid
                              from career.gmail_messages where last_run_id = {a.run}""")[0]
        backfill = ", backfill_completed_at = now(), backfill_oldest_at = coalesce(backfill_oldest_at, " \
                   f"(select min(internal_at) from career.gmail_messages))" if run["mode"] == "backfill" else ""
        psql(f"""update career.gmail_sync_state set
                   cursor_internal_ms = greatest(coalesce(cursor_internal_ms, 0),
                                                 coalesce((extract(epoch from {"'" + mx['at'] + "'::timestamptz" if mx['at'] else 'null::timestamptz'}) * 1000)::bigint, 0)),
                   cursor_message_id = coalesce({dollar(mx['mid']) if mx['mid'] else 'null'}, cursor_message_id),
                   last_success_at = now(){backfill}
                 where mailbox = {dollar(mailbox())};""", role="app")
    n = psql("select career.refresh_follow_ups();", role="app", args=("-At",)).strip()
    print(json.dumps({"run_id": a.run, "status": status, "new_follow_ups": int(n or 0)}))


def cmd_replay(a):
    """Re-ingest saved files into a fresh 'replay' run and report what changed."""
    before = query_json("""select (select count(*) from career.applications) apps, (select count(*) from career.application_events) events,
                                  (select count(*) from career.gmail_messages) msgs, (select count(*) from career.companies) companies,
                                  (select count(*) from career.interviews) interviews""")[0]
    run = query_json(f"""insert into career.gmail_sync_runs (mailbox, mode) values ({dollar(mailbox())}, 'replay') returning id""",
                     role="app")[0]["id"]
    res = ingest(run, a.files)
    psql(f"update career.gmail_sync_runs set finished_at = now(), status = 'succeeded' where id = {run};", role="app")
    after = query_json("""select (select count(*) from career.applications) apps, (select count(*) from career.application_events) events,
                                 (select count(*) from career.gmail_messages) msgs, (select count(*) from career.companies) companies,
                                 (select count(*) from career.interviews) interviews""")[0]
    print(json.dumps({"run_id": run, "result": res, "before": before, "after": after,
                      "idempotent": before == after and res.get("new", 0) == 0 and res.get("events_created", 0) == 0}, indent=2))


def cmd_status(a):
    print(table(query_json("""select mailbox, to_timestamp(cursor_internal_ms/1000.0) as cursor_at, last_success_at,
                                     backfill_completed_at from career.gmail_sync_state""")))
    print()
    print(table(query_json("""select id, mode, status, started_at, messages_in, messages_new, applications_created,
                                     events_created, needs_review, jsonb_array_length(errors) as errors
                                from career.gmail_sync_runs order by id desc limit 10""")))


def main():
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("start"); s.add_argument("--mode", default="incremental", choices=["incremental", "backfill"])
    s.add_argument("--after"); s.add_argument("--before"); s.set_defaults(fn=cmd_start)
    s = sub.add_parser("ingest"); s.add_argument("--run", type=int, required=True); s.add_argument("files", nargs="+")
    s.set_defaults(fn=cmd_ingest)
    s = sub.add_parser("finish"); s.add_argument("--run", type=int, required=True)
    s.add_argument("--status", choices=["succeeded", "failed", "partial"]); s.set_defaults(fn=cmd_finish)
    s = sub.add_parser("validate"); s.add_argument("files", nargs="+"); s.set_defaults(fn=cmd_validate)
    s = sub.add_parser("replay"); s.add_argument("files", nargs="+"); s.set_defaults(fn=cmd_replay)
    s = sub.add_parser("status"); s.set_defaults(fn=cmd_status)
    a = p.parse_args()
    sys.exit(a.fn(a) or 0)


if __name__ == "__main__":
    main()
