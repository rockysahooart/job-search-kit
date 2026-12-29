#!/usr/bin/env python3
"""Load phone leads (corporate front-desk numbers) into career.phone_leads.

  python3 scripts/load_phone_leads.py data/private/phone-leads.json

The file is a JSON array of objects with these keys:
- company, role, applied (YYYY-MM-DD)
- reply_status: no_reply or auto_rejected
- phone, line_type, office_city, source_url
- number_check: seen_on_source, verify or none
- verdict: call, maybe or skip
- verdict_reason, notes

Upserts on company. A rerun refreshes the lookup fields and never touches
call_status, called_on or call_note, which hold what happened on a call. The
application link is the most recent application to that company.
"""
import json, sys
import cwlib



def lit(v):
    return "null" if v in (None, "") else cwlib.dollar(str(v))


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    rows = json.load(open(sys.argv[1], encoding="utf-8-sig"))
    me = cwlib.settings()
    home = (me.get("city") or "").lower()
    near = [t.lower() for t in (me.get("search") or {}).get("home_terms", [])]
    vals = []
    for r in rows:
        city = r.get("office_city") or ""
        vals.append("(" + ",".join([
            lit(r["company"]), lit(r.get("role")), f"{lit(r.get('applied'))}::date",
            lit(r.get("reply_status") or "no_reply"), lit(r.get("phone")), lit(r["line_type"]), lit(city),
            "true" if any(t in city.lower() for t in near) else "false", "true" if home and home in city.lower() else "false",
            lit(r.get("source_url")), lit(r.get("number_check") or "none"), lit(r["verdict"]),
            lit(r.get("verdict_reason")), lit(r.get("notes"))]) + ")")
    out = cwlib.query_json(f"""
      insert into career.phone_leads (company, role, applied_on, reply_status, phone, line_type, office_city,
             is_home_region, is_home_city, source_url, number_check, verdict, verdict_reason, notes, application_id)
      select v.*, (select a.id from career.applications a join career.companies c on c.id = a.company_id
                    where a.merged_into_id is null and (c.name = v.company or v.company ilike c.name || ' (%')
                    order by a.applied_at desc nulls last limit 1)
        from (values {','.join(vals)}) as v(company, role, applied_on, reply_status, phone, line_type, office_city,
             is_home_region, is_home_city, source_url, number_check, verdict, verdict_reason, notes)
      on conflict (company) do update set
        role = excluded.role, applied_on = excluded.applied_on, reply_status = excluded.reply_status,
        phone = excluded.phone, line_type = excluded.line_type, office_city = excluded.office_city,
        is_home_region = excluded.is_home_region, is_home_city = excluded.is_home_city, source_url = excluded.source_url,
        number_check = excluded.number_check, verdict = excluded.verdict, verdict_reason = excluded.verdict_reason,
        notes = excluded.notes, application_id = coalesce(excluded.application_id, career.phone_leads.application_id),
        updated_at = now()
      returning verdict, application_id""", role="app")
    by = {}
    for o in out:
        by[o["verdict"]] = by.get(o["verdict"], 0) + 1
    linked = sum(1 for o in out if o["application_id"])
    print(f"loaded {len(out)} phone leads: {by}; {linked} linked to an application")


if __name__ == "__main__":
    main()
