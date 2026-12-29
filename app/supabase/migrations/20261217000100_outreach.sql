-- 0023 Outreach log: every message the user sends to a recruiter, design lead
-- or studio (email or LinkedIn), and what came back. Replaces
-- outreach/outreach-tracker.csv as the source of truth; scripts/load_outreach.py
-- loads that CSV, `cw.py outreach log|reply` writes new rows, and the Gmail
-- sync marks email rows replied (trigger below). Rows name third parties, so
-- the same private setup as the other career tables: no anon access.

create table if not exists career.outreach (
  id               bigint generated always as identity primary key,
  channel          text not null check (channel in ('email', 'linkedin_inmail', 'linkedin_connect', 'linkedin_dm')),
  organization     text not null,
  org_type         text,
  recipient_name   text not null,
  recipient_role   text,
  contact          text not null,                 -- email address or LinkedIn profile URL
  found_via        text,                          -- where the address or person was found
  opportunity      text,                          -- the role, or 'Speculative'
  subject          text,
  message_text     text,
  project_used     text,
  resume_file      text,
  gmail_message_id text,                          -- the sent message (email channel)
  gmail_thread_id  text,
  sent_on          date not null,
  status           text not null default 'sent'
                   check (status in ('sent', 'pending', 'replied', 'auto_reply', 'call_booked', 'no_reply', 'bounced')),
  replied_on       date,
  reply_note       text,
  reply_message_id text,
  application_id   bigint references career.applications(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (channel, contact, sent_on)
);

create index if not exists outreach_sent_on on career.outreach (sent_on desc);

alter table career.outreach enable row level security;
revoke all on career.outreach from public, anon, authenticated;
revoke all on sequence career.outreach_id_seq from public, anon, authenticated;
create policy reader_select on career.outreach for select to career_reader using (true);
grant select on career.outreach to career_reader;
grant select, insert, update on career.outreach to career_app;
grant usage on sequence career.outreach_id_seq to career_app;
create policy app_select on career.outreach for select to career_app using (true);
create policy app_insert on career.outreach for insert to career_app with check (true);
create policy app_update on career.outreach for update to career_app using (true) with check (true);

-- When the Gmail sync stores an inbound message in the same thread as an
-- outreach email, from the exact address written to, or from the same company
-- domain (not a free-mail domain), mark the outreach row replied.
create or replace function career.outreach_mark_reply() returns trigger
language plpgsql security definer set search_path = career, pg_temp as $$
begin
  if 'SENT' = any(coalesce(new.label_ids, '{}')) or new.from_address ~* '^(mailer-daemon|postmaster)@' then
    return new;
  end if;
  update career.outreach o
     set status = case when new.from_address ~* '^(no-?reply|do-?not-?reply|notifications?)@' then 'auto_reply' else 'replied' end,
         replied_on = new.internal_at::date,
         reply_note = left(coalesce(new.subject, '') || ': ' || coalesce(new.snippet, ''), 300),
         reply_message_id = new.message_id,
         updated_at = now()
   where o.channel = 'email'
     and o.status in ('sent', 'no_reply')
     and new.internal_at::date >= o.sent_on
     and (new.thread_id in (o.gmail_thread_id, o.gmail_message_id)
          or lower(new.from_address) = lower(o.contact)
          or (lower(new.from_domain) = lower(split_part(o.contact, '@', 2))
              and lower(new.from_domain) not in ('gmail.com', 'outlook.com', 'hotmail.com', 'yahoo.com', 'icloud.com')));
  return new;
end $$;

drop trigger if exists outreach_mark_reply on career.gmail_messages;
create trigger outreach_mark_reply after insert on career.gmail_messages
  for each row execute function career.outreach_mark_reply();
