#!/usr/bin/env python3
"""Rejections that can be answered: find them, save a draft for each, and store what comes back.

This never touches Gmail and never sends anything. The agent writes the words, the user approves
them, and the agent's own Gmail tool does the rest. See docs/rejection-replies.md.

  rejection_replies.py list [--days 30] [--all]     rejections you can ask about (--all: every rejection, with why not)
  rejection_replies.py draft <application id> --message-file F    save a draft; it appears on the dashboard
  rejection_replies.py sent <application id> [--message-file F]   the user approved it and it has just been sent
  rejection_replies.py discard <application id>                   throw away a draft that was not sent
  rejection_replies.py skip <application id> --why TEXT           don't ask about this one
  rejection_replies.py feedback <application id> --area A --theme T --phrase P [--change C] [--kind strength] [--message-id M]
  rejection_replies.py summary                       what the answers say, by area
"""
import argparse, sys
from pathlib import Path
from cwlib import dollar, psql, query_json, table

AREAS = ["portfolio", "resume", "skills", "experience", "interview", "other"]
WHY = {
    "cannot_reply": "nobody reads that address",
    "asked_recently": "this address was already asked in the last 90 days",
    "drafted": "a draft is waiting", "asked": "already asked", "answered": "already answered", "skipped": "you chose to skip it",
}


def row(app):
    rows = query_json(f"select * from career.v_rejection_replies where application_id = {int(app)}")
    if not rows:
        sys.exit(f"application {app} has no rejection email")
    return rows[0]


def words(path):
    text = Path(path).read_text(encoding="utf-8").strip()
    if not text:
        sys.exit("the message is empty")
    return text


def c_list(a):
    where = "" if a.all else f"where state = 'can_ask' and received_at > now() - interval '{int(a.days)} days'"
    rows = query_json(f"""select application_id, company, role, received_at::date as received, reply_address,
                                 address_kind, state, message_id, thread_id from career.v_rejection_replies {where}
                           order by address_kind = 'direct' desc, received_at desc""")
    for r in rows:
        if a.all:
            r["why_not"] = WHY.get(r["state"], "")
    print(table(rows) if rows else "No rejections to ask about.")


def c_draft(a):
    r, text = row(a.id), words(a.message_file)
    if r["state"] not in ("can_ask", "drafted"):
        sys.exit(f"Not drafted: {r['company']}, {WHY[r['state']]}.")
    if r["state"] == "drafted":
        psql(f"update career.outreach set message_text = {dollar(text)}, updated_at = now() where id = {r['outreach_id']};", role="app")
    else:
        busy = query_json(f"select organization from career.outreach where status = 'draft' and channel = 'email' and lower(contact) = {dollar(r['reply_address'])}")
        if busy:
            sys.exit(f"Not drafted: another draft to {r['reply_address']} is waiting.")
        subject = r["subject"] or "My application"
        if not subject.lower().startswith("re:"):
            subject = "Re: " + subject
        d = lambda v: "null" if v is None else dollar(str(v))
        psql(f"""insert into career.outreach (channel, organization, recipient_name, contact, found_via, opportunity, subject,
                     message_text, gmail_message_id, gmail_thread_id, status, application_id)
                 values ('email', {d(r['company'])}, {d(r['from_name'] or r['company'])}, {d(r['reply_address'])}, 'rejection email',
                         {d(r['role'])}, {d(subject)}, {dollar(text)}, {d(r['message_id'])}, {d(r['thread_id'])}, 'draft', {int(a.id)});""", role="app")
    print(f"Draft saved for {r['company']}, to {r['reply_address']}. Not sent.")


def c_sent(a):
    r = row(a.id)
    if r["state"] != "drafted":
        sys.exit(f"{r['company']} has no draft waiting.")
    text = f", message_text = {dollar(words(a.message_file))}" if a.message_file else ""
    psql(f"""update career.outreach set status = 'sent', sent_on = (now() at time zone career.tz())::date, updated_at = now(){text}
              where id = {r['outreach_id']};""", role="app")
    print(f"Recorded as sent to {r['company']}. The next Gmail sync looks for an answer.")


def c_discard(a):
    r = row(a.id)
    if r["state"] != "drafted":
        sys.exit(f"{r['company']} has no draft waiting.")
    psql(f"update career.outreach set status = 'discarded', updated_at = now() where id = {r['outreach_id']};", role="app")
    print("Draft thrown away.")


def c_skip(a):
    r = row(a.id)
    psql(f"update career.gmail_messages set reply_skipped = {dollar(a.why)} where message_id = {dollar(r['message_id'])};", role="app")
    print(f"{r['company']} skipped.")


def c_feedback(a):
    mid = a.message_id
    if not mid:
        got = query_json(f"""select reply_message_id as m from career.outreach where application_id = {int(a.id)}
                              and reply_message_id is not null order by id desc limit 1""")
        mid = got[0]["m"] if got else None
    if not mid:
        sys.exit("No answer is stored for this application. Sync Gmail first, or pass --message-id.")
    if len(a.phrase.split()) > 12:
        sys.exit("Keep --phrase to a few words, never the whole email.")
    change = dollar(a.change) if a.change else "null"
    psql(f"""insert into career.feedback_items (application_id, gmail_message_id, received_on, kind, area, theme, phrase, change_text)
             values ({int(a.id)}, {dollar(mid)}, coalesce((select internal_at::date from career.gmail_messages where message_id = {dollar(mid)}), now()::date),
                     '{a.kind}', '{a.area}', {dollar(a.theme)}, {dollar(a.phrase)}, {change})
             on conflict (gmail_message_id, theme) do update set area = excluded.area, phrase = excluded.phrase,
                     kind = excluded.kind, change_text = coalesce(excluded.change_text, career.feedback_items.change_text), updated_at = now();""", role="app")
    print("Feedback saved. It is on the Insights page.")


def c_summary(a):
    rows = query_json("""select coalesce(area, 'not sorted') as area, theme, kind, count(distinct gmail_message_id) as emails,
                                min(change_text) as change, min(change_status) as status
                           from career.feedback_items group by 1, 2, 3 order by 4 desc, 1, 2""")
    print(table(rows) if rows else "No written feedback yet.")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    s = p.add_subparsers(dest="cmd", required=True)
    x = s.add_parser("list"); x.add_argument("--days", type=int, default=30); x.add_argument("--all", action="store_true"); x.set_defaults(f=c_list)
    x = s.add_parser("draft"); x.add_argument("id", type=int); x.add_argument("--message-file", required=True); x.set_defaults(f=c_draft)
    x = s.add_parser("sent"); x.add_argument("id", type=int); x.add_argument("--message-file"); x.set_defaults(f=c_sent)
    x = s.add_parser("discard"); x.add_argument("id", type=int); x.set_defaults(f=c_discard)
    x = s.add_parser("skip"); x.add_argument("id", type=int); x.add_argument("--why", required=True); x.set_defaults(f=c_skip)
    x = s.add_parser("feedback"); x.add_argument("id", type=int); x.add_argument("--area", required=True, choices=AREAS)
    x.add_argument("--theme", required=True); x.add_argument("--phrase", required=True); x.add_argument("--change")
    x.add_argument("--kind", default="critique", choices=["critique", "strength"]); x.add_argument("--message-id"); x.set_defaults(f=c_feedback)
    x = s.add_parser("summary"); x.set_defaults(f=c_summary)
    a = p.parse_args()
    a.f(a)


if __name__ == "__main__":
    main()
