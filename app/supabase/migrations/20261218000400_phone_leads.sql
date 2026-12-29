-- Phone leads: a public front-desk, headquarters or office number for each
-- company the user applied to and has not heard back from, so the user can
-- call and ask to be transferred to someone about the application. Numbers come
-- only from the company's own site, SEC filings, or its official LinkedIn or
-- Google listing; never from data-broker sites, and never a personal line.
-- scripts/load_phone_leads.py loads them. The dashboard's Leads page reads them.
-- Read-only on the site: the call outcome is recorded by the agent.

create table if not exists career.phone_leads (
  id              bigint generated always as identity primary key,
  company         text not null unique,
  role            text,
  applied_on      date,
  application_id  bigint references career.applications(id),
  reply_status    text not null default 'no_reply'
                  check (reply_status in ('no_reply', 'auto_rejected')),
  phone           text,
  line_type       text not null check (line_type in ('HQ main', 'office', 'support', 'not found')),
  office_city     text,
  is_home_region        boolean not null default false,
  is_home_city       boolean not null default false,
  source_url      text,
  number_check    text not null default 'seen_on_source'
                  check (number_check in ('seen_on_source', 'verify', 'none')),
  verdict         text not null check (verdict in ('call', 'maybe', 'skip')),
  verdict_reason  text,
  notes           text,
  call_status     text not null default 'not_called'
                  check (call_status in ('not_called', 'called', 'transferred', 'voicemail', 'no_answer', 'wrong_number', 'do_not_call')),
  called_on       date,
  call_note       text,
  found_on        date not null default current_date,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists phone_leads_verdict on career.phone_leads (verdict, is_home_city desc, is_home_region desc, applied_on desc);

alter table career.phone_leads enable row level security;
revoke all on career.phone_leads from public, anon, authenticated;
revoke all on sequence career.phone_leads_id_seq from public, anon, authenticated;
create policy reader_select on career.phone_leads for select to career_reader using (true);
grant select on career.phone_leads to career_reader;
grant select, insert, update on career.phone_leads to career_app;
grant usage on sequence career.phone_leads_id_seq to career_app;
create policy app_select on career.phone_leads for select to career_app using (true);
create policy app_insert on career.phone_leads for insert to career_app with check (true);
create policy app_update on career.phone_leads for update to career_app using (true) with check (true);
