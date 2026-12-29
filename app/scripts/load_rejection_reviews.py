#!/usr/bin/env python3
"""Load data/private/rejection-wording.jsonl and rejection-postings.jsonl into
career.rejection_reviews (upsert by application_id). Rows without an
application id are matched through career.gmail_messages.message_id."""
import json, pathlib
import cwlib

D = pathlib.Path(__file__).resolve().parent.parent / "data" / "private"


def read(name):
    f = D / name
    return [json.loads(l) for l in f.read_text(encoding="utf-8").splitlines() if l.strip()] if f.exists() else []


wording = read("rejection-wording.jsonl")
postings = {r["application_id"]: r for r in read("rejection-postings.jsonl")}

ids = [w["message_id"] for w in wording if not w.get("application_id") and w.get("message_id")]
by_msg = {}
if ids:
    arr = ",".join(cwlib.dollar(i) for i in ids)
    for r in cwlib.query_json(f"select message_id, application_id from career.gmail_messages where message_id in ({arr}) and application_id is not null", "app"):
        by_msg[r["message_id"]] = r["application_id"]

def lit(v):
    if v is None: return "null"
    if isinstance(v, bool): return "true" if v else "false"
    if isinstance(v, (int, float)): return str(v)
    if isinstance(v, list): return "array[" + ",".join(cwlib.dollar(str(x)) for x in v) + "]::text[]" if v else "'{}'::text[]"
    return cwlib.dollar(str(v))

rows, skipped = [], []
for w in wording:
    app = w.get("application_id") or by_msg.get(w.get("message_id"))
    if not app: skipped.append(w.get("company") or "unknown"); continue
    p = postings.get(app, {})
    yr = p.get("years_required")
    vals = [app, w.get("message_id"), w.get("received_at"), w["wording_category"], w.get("mentions") or [],
            w.get("keeps_on_file"), w.get("human_signed"), w.get("sender_kind"), w.get("quote"),
            p.get("posting_found"), yr if isinstance(yr, int) else None, p.get("years_claimed"),
            p.get("hours_to_reject"), p.get("primary_factor"), p.get("secondary_factors") or [],
            p.get("evidence"), p.get("reframe")]
    rows.append("(" + ",".join(lit(v) for v in vals) + ")")

if not rows:
    raise SystemExit(f"nothing to load; no application found for: {skipped}")

cols = "application_id,message_id,received_at,wording_category,mentions,keeps_on_file,human_signed,sender_kind,quote,posting_found,years_required,years_claimed,hours_to_reject,primary_factor,secondary_factors,evidence,reframe"
upd = ",".join(f"{c}=excluded.{c}" for c in cols.split(",")[1:]) + ",reviewed_at=now()"
cwlib.psql(f"insert into career.rejection_reviews ({cols}) values {','.join(rows)} on conflict (application_id) do update set {upd};", role="app")
print(len(rows), "loaded; skipped (no application):", skipped)
