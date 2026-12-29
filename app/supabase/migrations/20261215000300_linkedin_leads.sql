-- 0019 LinkedIn leads: UX and product design openings advertised in LinkedIn
-- posts by hiring managers, design leads, founders and in-house recruiters.
-- One row per post. Loaded by scripts/load_linkedin_leads.py from a local JSON
-- file (data/private/, gitignored); read by the dashboard's /linkedin page,
-- which is behind its own password because rows name third parties.

insert into career.application_sources (code, name, kind)
values ('linkedin_post', 'LinkedIn post', 'network')
on conflict (code) do nothing;

create table if not exists career.linkedin_leads (
  id                bigint generated always as identity primary key,
  post_url          text not null unique,            -- linkedin.com/posts/... (no tracking parameters)
  post_date         date not null,                   -- from the post's activity id
  poster_name       text not null,
  poster_title      text,
  company           text not null,
  role_title        text not null,
  seniority         text,                            -- junior, mid, senior, lead, ... as the posting says
  years_required    text,                            -- the posting's own words, e.g. '3-5 years'
  location          text,
  work_arrangement  text check (work_arrangement in ('remote', 'hybrid', 'onsite', 'unknown')),
  how_to_apply      text not null,                   -- in the post's own terms
  apply_methods     text[] not null default '{}'
                    check (apply_methods <@ array['link', 'dm', 'email', 'comment', 'connect']::text[]),
  apply_url         text,
  apply_url_status  text not null default 'none'
                    check (apply_url_status in ('open', 'closed', 'internal_only', 'not_found', 'unchecked', 'none')),
  apply_checked_at  timestamptz,
  contact_name      text,                            -- whom the post says to contact, if anyone
  contact_email     text,                            -- a public address given in the post
  contact_notes     text,
  fit               text not null check (fit in ('strong', 'good', 'stretch', 'not_a_fit')),
  fit_notes         text,
  source_id         smallint references career.application_sources(id),
  search_query      text,
  found_at          timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists linkedin_leads_post_date on career.linkedin_leads (post_date desc);

alter table career.linkedin_leads enable row level security;
revoke all on career.linkedin_leads from public, anon, authenticated;
revoke all on sequence career.linkedin_leads_id_seq from public, anon, authenticated;
create policy reader_select on career.linkedin_leads for select to career_reader using (true);
grant select on career.linkedin_leads to career_reader;
grant select, insert, update on career.linkedin_leads to career_app;
grant usage on sequence career.linkedin_leads_id_seq to career_app;
create policy app_select on career.linkedin_leads for select to career_app using (true);
create policy app_insert on career.linkedin_leads for insert to career_app with check (true);
create policy app_update on career.linkedin_leads for update to career_app using (true) with check (true);

-- Leads with the applications already made at the same company (by
-- normalized company name), so the page can flag them.
create or replace view career.v_linkedin_leads with (security_invoker = true) as
select l.*,
       a.applied_roles,
       (a.applied_roles is not null) as already_applied,
       a.applied_same_role
  from career.linkedin_leads l
  left join lateral (
    select string_agg(ap.role_title || ' (' || ap.status::text || ')', '; ' order by ap.applied_at desc nulls last) as applied_roles,
           bool_or(career.norm_role(ap.role_title) = career.norm_role(l.role_title)) as applied_same_role
      from career.applications ap
      join career.companies c on c.id = ap.company_id
     where c.name_norm = career.norm_company(l.company)
  ) a on true;

grant select on career.v_linkedin_leads to career_reader, career_app;
