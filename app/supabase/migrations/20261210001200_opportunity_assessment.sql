-- 0012 opportunity assessment: what the agent records after reading a full job description.
-- Filled by scripts/assess.py from data/assessments/*.json. Every field is inferred from the
-- posting text (source_ref = posting URL) except recommended_resume, which is a judgment.

set search_path = career, extensions;

alter table job_postings
  add column if not exists industry                 text,
  add column if not exists seniority                text check (seniority in ('associate', 'mid', 'senior', 'staff_plus', 'unknown')),
  add column if not exists platform                 text,          -- greenhouse, lever, ashby, workday, ...
  add column if not exists eligibility              text,          -- e.g. "US remote; no sponsorship needed"
  add column if not exists relevant_qualifications  jsonb not null default '[]',
  add column if not exists qualification_gaps       jsonb not null default '[]',
  add column if not exists recommended_resume       text references resume_iterations(code),
  add column if not exists customization_required   boolean,
  add column if not exists customization_note       text,
  add column if not exists priority                 smallint check (priority between 1 and 3),  -- 1 apply first
  add column if not exists assessed_at              timestamptz;

create or replace view career.v_job_feed with (security_invoker = true) as
select p.id, c.name as company, p.title, p.location, p.work_mode, p.url, p.external_job_id as req_id,
       p.fit_score, p.match_rationale, p.posted_at, p.fetched_at, p.last_seen_at, p.posting_status, p.feed_code,
       exists (select 1 from career.applications a where a.company_id = p.company_id
                 and (a.role_norm = p.title_norm or a.job_posting_id = p.id)) as already_applied,
       exists (select 1 from career.applications a where a.company_id = p.company_id) as applied_to_company,
       exists (select 1 from career.application_queue q where q.job_posting_id = p.id) as queued,
       p.industry, p.seniority, p.platform, p.eligibility, p.relevant_qualifications, p.qualification_gaps,
       p.recommended_resume, p.customization_required, p.customization_note, p.priority, p.assessed_at
  from career.job_postings p join career.companies c on c.id = p.company_id
 where not p.dismissed
 order by p.posting_status = 'open' desc, p.priority asc nulls last, p.fit_score desc nulls last, p.posted_at desc nulls last;
grant select on career.v_job_feed to career_reader, career_app;
