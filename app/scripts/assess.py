#!/usr/bin/env python3
"""Opportunity assessment: the step between discovery and applying.

  python3 assess.py candidates [--hours 72]      # fresh, unassessed, open postings worth reading
  python3 assess.py jd ID [ID ...]                # print job descriptions (plain text) for reading
  python3 assess.py load FILE.json                # write assessments (data/assessments/*.json)
  python3 assess.py report [--hours 72] [--out F] # markdown list of assessed opportunities

An assessment file is a JSON list. Each item names a posting by "id" (job_postings.id) or "url",
and may add a posting that discovery did not find ("company", "title", "url", "location",
"posted_at", "platform", "jd_file"). Fields: industry, seniority (associate|mid|senior|
staff_plus|unknown), platform, eligibility, relevant_qualifications [..], qualification_gaps [..],
recommended_resume (a registered resume label), customization_required (bool),
customization_note, priority (1 apply first, 2 good, 3 stretch). Posting date, location and URL
come from the board (verified); the rest is the agent's reading of the full description (inferred).
"""
import argparse, json, re, sys
from pathlib import Path
from cwlib import psql, query_json



def q(v):
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return str(v)
    if isinstance(v, (list, dict)):
        v = json.dumps(v, ensure_ascii=False)
    return "'" + str(v).replace("'", "''") + "'"


def candidates(a):
    rows = query_json(f"""
      select id, company, title, location, posted_at, url, already_applied, applied_to_company, feed_code
        from career.v_job_feed
       where posting_status = 'open' and assessed_at is null
         and posted_at >= (now() at time zone career.tz())::date - {int(a.hours) // 24}
       order by posted_at desc, fit_score desc nulls last""")
    for r in rows:
        flag = " ALREADY APPLIED" if r["already_applied"] else (" (applied to company before)" if r["applied_to_company"] else "")
        print(f"{r['id']:>5}  {r['posted_at']}  {r['company']} | {r['title']} | {r['location']}{flag}\n       {r['url']}")
    print(f"\n{len(rows)} candidate(s)")


def jd(a):
    for i in a.ids:
        r = query_json(f"select c.name company, p.title, p.location, p.posted_at, p.url, p.jd_text from career.job_postings p "
                       f"join career.companies c on c.id = p.company_id where p.id = {int(i)}")
        if not r:
            print(f"# {i}: not found"); continue
        r = r[0]
        text = re.sub(r"\n{3,}", "\n\n", (r["jd_text"] or "(no description stored)")).strip()
        print(f"# {i} | {r['company']} | {r['title']} | {r['location']} | posted {r['posted_at']}\n{r['url']}\n\n{text}\n")


COLS = ("industry", "seniority", "platform", "eligibility", "relevant_qualifications", "qualification_gaps",
        "recommended_resume", "customization_required", "customization_note", "priority")


def load(a):
    items = json.loads(Path(a.file).read_text(encoding="utf-8-sig"))
    for it in items:
        pid = it.get("id")
        if not pid and it.get("url"):
            r = query_json(f"select id from career.job_postings where url = {q(it['url'])}")
            pid = r[0]["id"] if r else None
        if not pid:
            jd_text = Path(it["jd_file"]).read_text() if it.get("jd_file") else None
            co = query_json(f"select career.upsert_company({q(it['company'])}, 'verified', 'job_board', "
                            f"{q(it['url'])}) as id", role="app")[0]["id"]
            r = query_json(f"""
              insert into career.job_postings (company_id, title, url, location, jd_text, posted_at, verification,
                                               source_kind, source_ref, fetched_at, last_seen_at)
              values ({int(co)}, {q(it['title'])}, {q(it['url'])}, {q(it.get('location'))}, {q(jd_text)},
                      {q(it.get('posted_at'))}, 'verified', 'job_board', {q(it['url'])}, now(), now())
              on conflict do nothing returning id""", role="app")
            if not r:
                print(f"skip (duplicate): {it.get('company')} | {it.get('title')}"); continue
            pid = r[0]["id"]
        sets = ", ".join(f"{c} = {q(it[c])}" for c in COLS if c in it)
        psql(f"update career.job_postings set {sets}, assessed_at = now(), updated_at = now() where id = {int(pid)}", role="app")
        print(f"assessed {pid}: {it.get('company', '')} {it.get('title', '')} -> {it.get('recommended_resume')}")


def report(a):
    rows = query_json(f"""
      select id, company, title, industry, posted_at, location, platform, url, seniority, eligibility,
             relevant_qualifications, qualification_gaps, recommended_resume, customization_required,
             customization_note, priority, already_applied
        from career.v_job_feed
       where assessed_at is not null and posting_status = 'open'
         and posted_at >= (now() at time zone career.tz())::date - {int(a.hours) // 24}
       order by priority asc nulls last, posted_at desc""")
    skipped = [r for r in rows if not r["recommended_resume"]]
    rows = [r for r in rows if r["recommended_resume"]]
    out = [f"# Opportunities posted in the last {a.hours} hours\n"]
    for r in rows:
        cust = "yes: " + (r["customization_note"] or "") if r["customization_required"] else "no"
        out.append(f"## P{r['priority'] or '?'} {r['company']}: {r['title']}\n"
                   f"- Industry: {r['industry']} | Seniority: {r['seniority']} | Posted: {r['posted_at']} | {r['location']}\n"
                   f"- Platform: {r['platform']} | Apply: {r['url']}\n"
                   f"- Eligibility: {r['eligibility']}\n"
                   f"- Matches: {'; '.join(r['relevant_qualifications'] or [])}\n"
                   f"- Gaps: {'; '.join(r['qualification_gaps'] or []) or 'none found'}\n"
                   f"- Resume: {r['recommended_resume']} | Customization: {cust}"
                   + (" | ALREADY APPLIED" if r["already_applied"] else "") + "\n")
    if skipped:
        out.append("## Reviewed, not a fit\n" + "".join(
            f"- {r['company']}: {r['title']} ({'; '.join(r['qualification_gaps'] or []) or r['customization_note']})\n"
            for r in skipped))
    text = "\n".join(out) if rows or skipped else out[0] + "\nNo assessed opportunities in this window.\n"
    if a.out:
        Path(a.out).write_text(text); print(f"wrote {a.out} ({len(rows)} opportunities)")
    else:
        print(text)


def main():
    p = argparse.ArgumentParser()
    s = p.add_subparsers(dest="cmd", required=True)
    x = s.add_parser("candidates"); x.add_argument("--hours", default=72); x.set_defaults(f=candidates)
    x = s.add_parser("jd"); x.add_argument("ids", nargs="+"); x.set_defaults(f=jd)
    x = s.add_parser("load"); x.add_argument("file"); x.set_defaults(f=load)
    x = s.add_parser("report"); x.add_argument("--hours", default=72); x.add_argument("--out"); x.set_defaults(f=report)
    a = p.parse_args(); a.f(a)


if __name__ == "__main__":
    main()
