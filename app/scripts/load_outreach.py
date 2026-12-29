#!/usr/bin/env python3
"""Import messages already sent to recruiters and contacts, from a CSV, into career.outreach.

  python3 scripts/load_outreach.py data/private/outreach.csv

Columns: channel (email, linkedin_dm, linkedin_inmail or linkedin_connect), organization, recipient_name,
recipient_role, contact (address or profile URL), sent_on (YYYY-MM-DD), and optionally opportunity, subject,
message_text, status, reply_note, gmail_message_id. Running it again never overwrites a reply recorded later.
Log new messages with `cw.py outreach log` instead.
"""
import csv, sys
import cwlib

COLS = ["channel", "organization", "recipient_name", "recipient_role", "contact", "sent_on", "opportunity", "subject",
        "message_text", "status", "reply_note", "gmail_message_id"]
NEED = ("channel", "organization", "recipient_name", "contact", "sent_on")


def lit(c, v):
    v = (v or "").strip() or ("sent" if c == "status" else None)
    return "null" if v is None else cwlib.dollar(v) + ("::date" if c == "sent_on" else "")


def main(path):
    rows = list(csv.DictReader(open(path, encoding="utf-8-sig")))
    for n, r in enumerate(rows, 2):
        gone = [c for c in NEED if not (r.get(c) or "").strip()]
        if gone:
            sys.exit(f"line {n} is missing {', '.join(gone)}")
    if not rows:
        sys.exit("the file has no rows")
    vals = ",".join("(" + ",".join(lit(c, r.get(c)) for c in COLS) + ")" for r in rows)
    cwlib.psql(f"""insert into career.outreach ({', '.join(COLS)}) values {vals}
      on conflict (channel, contact, sent_on) do update set
        message_text = coalesce(career.outreach.message_text, excluded.message_text),
        status = case when career.outreach.status in ('sent', 'pending', 'no_reply') then excluded.status else career.outreach.status end,
        reply_note = coalesce(career.outreach.reply_note, excluded.reply_note), updated_at = now();""", role="app")
    print(cwlib.table(cwlib.query_json("select channel, status, count(*) n from career.outreach group by 1, 2 order by 1, 2")))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
