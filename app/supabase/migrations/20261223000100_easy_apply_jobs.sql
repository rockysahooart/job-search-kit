-- Easy Apply jobs: LinkedIn listings that only offer LinkedIn Easy Apply.
-- The rule is never to apply through Easy Apply, so these are logged here
-- for the owner to review, or to find the same role on the company's own
-- site. One row per LinkedIn job id. Loaded by scripts/load_easy_apply.py;
-- read by the dashboard's /easy-apply page.

create table if not exists career.easy_apply_jobs (
  id                bigint generated always as identity primary key,
  linkedin_job_id   text not null unique,            -- the currentJobId from the LinkedIn URL
  company           text not null,
  role_title        text not null,
  location          text,
  work_arrangement  text check (work_arrangement in ('remote', 'hybrid', 'onsite', 'unknown')),
  pay               text,                            -- as LinkedIn shows it, if it does
  posted            text,                            -- LinkedIn's own words, e.g. '2 days ago'
  applicants        text,                            -- e.g. 'Over 100 applicants', if shown
  role_family       text,                            -- ux, product_owner, business_analyst, analyst, other
  company_site_url  text,                            -- the same role on the company's own site, if found
  status            text not null default 'logged'
                    check (status in ('logged', 'found_on_company_site', 'applied_on_company_site', 'not_a_fit')),
  notes             text,
  search_query      text,
  found_at          timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists easy_apply_jobs_found_at on career.easy_apply_jobs (found_at desc);

alter table career.easy_apply_jobs enable row level security;
revoke all on career.easy_apply_jobs from public, anon, authenticated;
revoke all on sequence career.easy_apply_jobs_id_seq from public, anon, authenticated;
create policy reader_select on career.easy_apply_jobs for select to career_reader using (true);
grant select on career.easy_apply_jobs to career_reader;
grant select, insert, update on career.easy_apply_jobs to career_app;
grant usage on sequence career.easy_apply_jobs_id_seq to career_app;
create policy app_select on career.easy_apply_jobs for select to career_app using (true);
create policy app_insert on career.easy_apply_jobs for insert to career_app with check (true);
create policy app_update on career.easy_apply_jobs for update to career_app using (true) with check (true);

-- Easy Apply jobs with any application already made at the same company.
create or replace view career.v_easy_apply_jobs with (security_invoker = true) as
select e.*,
       a.applied_roles,
       (a.applied_roles is not null) as already_applied
  from career.easy_apply_jobs e
  left join lateral (
    select string_agg(ap.role_title || ' (' || ap.status::text || ')', '; ' order by ap.applied_at desc nulls last) as applied_roles
      from career.applications ap
      join career.companies c on c.id = ap.company_id
     where c.name_norm = career.norm_company(e.company)
  ) a on true;

grant select on career.v_easy_apply_jobs to career_reader, career_app;
