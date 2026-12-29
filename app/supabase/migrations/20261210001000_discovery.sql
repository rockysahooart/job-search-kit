-- 0010 job discovery: fetch bookkeeping and match rationale on postings,
-- one row per discovery run.

set search_path = career, extensions;

alter table job_postings
  add column if not exists fetched_at       timestamptz,
  add column if not exists last_seen_at     timestamptz,
  add column if not exists feed_code        text,          -- job_feed_sources.code
  add column if not exists board            text,          -- greenhouse board token, lever site, ashby board
  add column if not exists match_rationale  jsonb not null default '{}',
  add column if not exists dismissed        boolean not null default false;

create table job_discovery_runs (
  id            bigint generated always as identity primary key,
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  status        text not null default 'running' check (status in ('running', 'succeeded', 'partial', 'failed')),
  boards_ok     integer not null default 0,
  boards_failed integer not null default 0,
  jobs_seen     integer not null default 0,
  jobs_matched  integer not null default 0,
  jobs_new      integer not null default 0,
  jobs_closed   integer not null default 0,
  errors        jsonb not null default '[]',
  trigger       text not null default 'manual' check (trigger in ('manual', 'schedule'))
);
alter table job_discovery_runs enable row level security;
revoke all on job_discovery_runs from public, anon, authenticated;
grant select on job_discovery_runs to career_reader;
grant select, insert, update on job_discovery_runs to career_app;
create policy reader_select on job_discovery_runs for select to career_reader using (true);
create policy app_select on job_discovery_runs for select to career_app using (true);
create policy app_insert on job_discovery_runs for insert to career_app with check (true);
create policy app_update on job_discovery_runs for update to career_app using (true) with check (true);
grant usage, select on all sequences in schema career to career_app;

create or replace view career.v_job_feed with (security_invoker = true) as
select p.id, c.name as company, p.title, p.location, p.work_mode, p.url, p.external_job_id as req_id,
       p.fit_score, p.match_rationale, p.posted_at, p.fetched_at, p.last_seen_at, p.posting_status, p.feed_code,
       exists (select 1 from career.applications a where a.company_id = p.company_id
                 and (a.role_norm = p.title_norm or a.job_posting_id = p.id)) as already_applied,
       exists (select 1 from career.applications a where a.company_id = p.company_id) as applied_to_company,
       exists (select 1 from career.application_queue q where q.job_posting_id = p.id) as queued
  from career.job_postings p join career.companies c on c.id = p.company_id
 where not p.dismissed
 order by p.posting_status = 'open' desc, p.fit_score desc nulls last, p.posted_at desc nulls last;
grant select on career.v_job_feed to career_reader, career_app;
