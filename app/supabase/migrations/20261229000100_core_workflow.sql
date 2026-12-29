-- The core loop: apply where no account is needed, log the rest as leads,
-- and keep every resume version with what changed and what came of it.

-- ---------------------------------------------------------------- where a form lives
-- Worked out from the apply URL. job_postings.account_needed overrides it once the
-- agent has seen the form.
create or replace function career.apply_route(p_url text, p_feed text default null) returns text
language sql immutable set search_path = pg_catalog as $$
  with u as (select lower(coalesce(substring(p_url from '^https?://([^/?#]+)'), '')) as host, lower(coalesce(p_url, '')) as url)
  select case
    when url like 'mailto:%' then 'no_account'
    when host ~ '(^|\.)linkedin\.com$' then 'easy_apply'
    when host ~ '(myworkdayjobs\.com|workday\.com|icims\.com|taleo\.net|successfactors\.(com|eu)|sapsf\.com|paycomonline\.(net|com)|oraclecloud\.com|adp\.com|ultipro\.com|ukg\.net|usajobs\.gov|governmentjobs\.com)$' then 'account'
    when host ~ '(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|forms\.gle)$' then 'no_account'
    when host = 'docs.google.com' and url like '%/forms/%' then 'no_account'
    when coalesce(p_feed, '') in ('greenhouse_boards', 'lever_postings', 'ashby_postings') or url ~ '[?&]gh_jid=' then 'no_account'
    else 'unknown' end
  from u
$$;
comment on function career.apply_route(text, text) is 'no_account, account, easy_apply or unknown, from the apply URL';

alter table career.job_postings
  add column if not exists account_needed boolean,          -- null: worked out from the URL
  add column if not exists lead_status text not null default 'open' check (lead_status in ('open', 'applied', 'not_a_fit')),
  add column if not exists lead_note text;                  -- why the agent could not finish it
comment on column career.job_postings.account_needed is 'What the form really needs, once seen. Null means career.apply_route decides.';

create or replace view career.v_apply_list with (security_invoker = true) as
select p.id, c.name as company, p.title, p.location, p.work_mode, p.url, p.feed_code, p.posted_at, p.discovered_at, p.fit_score,
       p.priority, p.recommended_resume, p.customization_required, p.lead_status, p.lead_note,
       case when p.account_needed then 'account'
            when p.account_needed is false then 'no_account'
            else career.apply_route(p.url, p.feed_code) end as route
  from career.job_postings p
  join career.companies c on c.id = p.company_id
 where not p.dismissed and p.posting_status = 'open' and p.lead_status = 'open'
   and not exists (select 1 from career.applications a where a.company_id = p.company_id and a.merged_into_id is null);
comment on view career.v_apply_list is 'Open postings at companies not applied to yet, with where the form lives';

-- ---------------------------------------------------------------- resume versions
alter table career.resume_versions add column if not exists change_note text;
comment on column career.resume_versions.change_note is 'What changed from the parent version, in one line';

create or replace view career.v_resume_versions with (security_invoker = true) as
select v.id, v.label, v.iteration_code, i.name as resume, i.status::text as status, v.kind, p.label as parent, v.change_note, v.created_at,
       jc.name as made_for_company, jp.title as made_for_role,
       (select count(*) from career.applications a where a.resume_version_id = v.id and a.merged_into_id is null)::int as sent,
       (select count(*) from career.applications a where a.resume_version_id = v.id and a.merged_into_id is null
           and a.status::text in ('recruiter_screen', 'assessment', 'interviewing', 'offer', 'accepted'))::int as conversations,
       (select count(*) from career.applications a where a.resume_version_id = v.id and a.merged_into_id is null and a.status::text = 'rejected')::int as rejected,
       coalesce((select jsonb_object_agg(f.format, f.id) from career.resume_files f where f.resume_version_id = v.id), '{}') as files
  from career.resume_versions v
  join career.resume_iterations i on i.code = v.iteration_code
  left join career.resume_versions p on p.id = v.parent_version_id
  left join career.job_postings jp on jp.id = v.job_posting_id
  left join career.companies jc on jc.id = jp.company_id;

-- ---------------------------------------------------------------- interview study guide
alter table career.interviews add column if not exists study jsonb not null default '{}'::jsonb;
comment on column career.interviews.study is
  'Flashcards and quiz: {"questions":[{"part","front","back"}],"terms":[{"term","meaning","note"}],"choices":[{"prompt","answer","wrong":[3],"why"}],"flow":[{"term","does","note"}],"ask":[],"close":""}';

-- ---------------------------------------------------------------- the four numbers at the top of Overview
create or replace view career.v_core_counts with (security_invoker = true) as
select (select count(*) from career.v_apply_list where route = 'no_account' and lead_note is null)::int as ready,
       (select count(*) from career.v_apply_list where route = 'account' or lead_note is not null)::int as account_leads,
       (select count(*) from career.v_linkedin_leads where not already_applied and fit <> 'not_a_fit')::int as linkedin_leads,
       (select count(*) from career.resume_versions)::int as resume_versions;

grant select on career.v_apply_list, career.v_resume_versions, career.v_core_counts to career_reader, career_app;
grant execute on function career.apply_route(text, text) to career_reader, career_app;
