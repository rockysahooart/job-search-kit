#!/usr/bin/env python3
"""Load LinkedIn post leads into career.linkedin_leads (upsert by post_url).

  python3 scripts/load_linkedin_leads.py data/private/linkedin-leads-YYYY-MM-DD.json

The JSON file is a list of objects with the table's columns (see migration
20261215000300_linkedin_leads.sql). It stays in data/private/ (gitignored)
because it names third parties. Post URLs must be stored without tracking
parameters (LinkedIn share links carry the sharer's id in `rcm`).
"""
import json, sys
from urllib.parse import urlsplit, urlunsplit
import cwlib

COLS = ["post_url", "post_date", "poster_name", "poster_title", "company", "role_title", "seniority",
        "years_required", "location", "work_arrangement", "how_to_apply", "apply_methods", "apply_url",
        "apply_url_status", "contact_name", "contact_email", "contact_notes", "fit", "fit_notes", "search_query"]


def lit(v):
    if v is None:
        return "null"
    if isinstance(v, list):
        return "array[" + ",".join(cwlib.dollar(str(x)) for x in v) + "]::text[]" if v else "'{}'::text[]"
    return cwlib.dollar(str(v))


def clean_url(u):
    p = urlsplit(u)
    return urlunsplit((p.scheme, p.netloc, p.path, "", ""))


def main(path):
    leads = json.load(open(path, encoding="utf-8-sig"))
    need = ("post_url", "post_date", "poster_name", "company", "role_title", "how_to_apply", "fit")
    for n, r in enumerate(leads, 1):
        gone = [c for c in need if not r.get(c)]
        if gone:
            sys.exit(f"lead {n} is missing {', '.join(gone)}")
    if not leads:
        sys.exit("the file has no leads")
    rows = []
    for r in leads:
        r["post_url"] = clean_url(r["post_url"])
        r["apply_url_status"] = r.get("apply_url_status") or ("unchecked" if r.get("apply_url") else "none")
        r["apply_methods"] = r.get("apply_methods") or []
        vals = [lit(r.get(c)) for c in COLS]
        checked = "now()" if r.get("apply_url") else "null"
        rows.append("(" + ",".join(vals) + f",{checked},(select id from career.application_sources where code = 'linkedin_post'))")
    cols = ",".join(COLS) + ",apply_checked_at,source_id"
    upd = ",".join(f"{c}=excluded.{c}" for c in COLS[1:]) + ",apply_checked_at=excluded.apply_checked_at,updated_at=now()"
    cwlib.psql(f"insert into career.linkedin_leads ({cols}) values {','.join(rows)} "
               f"on conflict (post_url) do update set {upd};", role="app")
    summary = cwlib.query_json("select fit, count(*) n, count(*) filter (where apply_url is not null) with_link, "
                               "count(*) filter (where already_applied) applied from career.v_linkedin_leads group by fit order by fit")
    print(f"{len(rows)} upserted from {path}")
    for s in summary:
        print(f"  {s['fit']:<10} {s['n']:>3} leads, {s['with_link']} with an apply link, {s['applied']} at companies already applied to")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
