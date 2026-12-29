#!/usr/bin/env python3
"""Log LinkedIn Easy Apply jobs into career.easy_apply_jobs (upsert by job id).

  python3 scripts/load_easy_apply.py data/private/easy-apply-YYYY-MM-DD.json

The JSON file is a list of objects with the table's columns (see migration
20261223000100_easy_apply_jobs.sql). linkedin_job_id, company and role_title
are required. Re-running updates the row; status and company_site_url are only
overwritten when the file gives them.
"""
import json, sys
import cwlib

COLS = ["linkedin_job_id", "company", "role_title", "location", "work_arrangement", "pay", "posted",
        "applicants", "role_family", "company_site_url", "status", "notes", "search_query"]
KEEP_IF_NULL = {"company_site_url", "status", "notes"}


def lit(v):
    return "null" if v is None or v == "" else cwlib.dollar(str(v))


def main(path):
    rows = json.load(open(path, encoding="utf-8-sig"))
    if not rows:
        print("no rows")
        return
    values = []
    for r in rows:
        for k in ("linkedin_job_id", "company", "role_title"):
            if not r.get(k):
                sys.exit(f"missing {k}: {r}")
        r.setdefault("status", "logged")
        values.append("(" + ",".join(lit(r.get(c)) for c in COLS) + ")")
    sets = ",".join(
        f"{c}=coalesce(excluded.{c}, career.easy_apply_jobs.{c})" if c in KEEP_IF_NULL else f"{c}=excluded.{c}"
        for c in COLS if c != "linkedin_job_id"
    )
    sql = (f"insert into career.easy_apply_jobs ({','.join(COLS)}) values {','.join(values)} "
           f"on conflict (linkedin_job_id) do update set {sets}, updated_at=now() returning linkedin_job_id")
    out = cwlib.query_json(sql, role="app")
    print(f"upserted {len(out)}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
