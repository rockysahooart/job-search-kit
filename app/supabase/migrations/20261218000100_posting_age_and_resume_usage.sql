-- 0020 When was the job posted, and which resume went out?
-- posting_posted_at: the posting's publish date, from the ATS's public job API
-- (Ashby publishedAt, Greenhouse first_published, Lever createdAt) or the run notes.
alter table career.applications
  add column if not exists posting_posted_at timestamptz,
  add column if not exists posting_posted_at_source text;

-- One row per application with a usable posting date, how old the posting was when
-- I applied, and the first rejection / first positive reply after that.
create or replace view career.v_posting_age with (security_invoker = true) as
with a as (
  select a.id, a.applied_at,
    coalesce(
      a.posting_posted_at,
      (select p.posted_at from career.job_postings p where p.posted_at is not null and p.url = a.link limit 1),
      (substring(a.notes from '(?i)posted (\d{4}-\d{2}-\d{2})'))::date::timestamptz + interval '12 hours',
      a.applied_at - make_interval(hours => (substring(a.notes from '(?i)posted (\d+) hours? ago'))::int),
      a.applied_at - make_interval(days => (substring(a.notes from '(?i)posted (\d+) days? ago'))::int),
      (select max(p.posted_at) from career.job_postings p
        where p.company_id = a.company_id and p.posted_at is not null
          and (p.title_norm = a.role_norm or lower(p.title) = lower(a.role_title)))
    ) as posted_at
  from career.applications a
  where a.merged_into_id is null and a.applied_at is not null
), r as (
  select e.application_id,
    min(e.occurred_at) filter (where e.event_type = 'rejected') as rejected_at,
    min(e.occurred_at) filter (where e.event_type in ('interview_scheduled','recruiter_screen','assessment_sent')) as positive_at
  from career.application_events e group by 1
)
select a.id as application_id, a.applied_at, a.posted_at,
  greatest(0, extract(epoch from (a.applied_at - a.posted_at)) / 86400.0) as age_days,
  r.rejected_at, r.positive_at
from a left join r on r.application_id = a.id
where a.posted_at is not null and a.posted_at <= a.applied_at + interval '1 day';

create or replace view career.v_posting_age_response with (security_invoker = true) as
with b as (
  select *,
    case when age_days < 2 then 1 when age_days < 8 then 2 when age_days < 15 then 3
         when age_days < 31 then 4 else 5 end as bucket_order
  from career.v_posting_age
)
select bucket_order,
  (array['Posted 0 to 1 days before','Posted 2 to 7 days before','Posted 8 to 14 days before',
         'Posted 15 to 30 days before','Posted 31+ days before'])[bucket_order] as bucket,
  count(*)::int as applications,
  count(positive_at)::int as positive,
  count(*) filter (where rejected_at is not null and positive_at is null)::int as rejected,
  count(*) filter (where rejected_at is null and positive_at is null)::int as no_reply,
  round((percentile_cont(0.5) within group (order by
    extract(epoch from (coalesce(positive_at, rejected_at) - applied_at)) / 86400.0))::numeric, 1) as median_days_to_reply
from b group by bucket_order order by bucket_order;

-- Which resume each application used: the registered version, else the PDF
-- named in the application's notes.
create or replace view career.v_resume_usage with (security_invoker = true) as
with a as (
  select a.id, rv.label,
    coalesce((select f.filename from career.resume_files f where f.resume_version_id = a.resume_version_id limit 1),
             substring(a.notes from '([A-Za-z0-9_-]*[Rr]esume[A-Za-z0-9_-]*\.pdf)')) as file
  from career.applications a left join career.resume_versions rv on rv.id = a.resume_version_id
  where a.merged_into_id is null and a.applied_at is not null
), j as (
  select coalesce(a.label, a.file) as version, a.file, r.rejected_at, r.positive_at
  from a left join (
    select e.application_id,
      min(e.occurred_at) filter (where e.event_type = 'rejected') as rejected_at,
      min(e.occurred_at) filter (where e.event_type in ('interview_scheduled','recruiter_screen','assessment_sent')) as positive_at
    from career.application_events e group by 1) r on r.application_id = a.id
  where coalesce(a.label, a.file) is not null
)
select version as resume,
  mode() within group (order by file) as file,
  count(distinct file)::int as file_count,
  count(*)::int as applications,
  count(positive_at)::int as positive,
  count(*) filter (where rejected_at is not null and positive_at is null)::int as rejected,
  count(*) filter (where rejected_at is null and positive_at is null)::int as no_reply
from j group by version order by count(*) desc;

grant select on career.v_posting_age, career.v_posting_age_response, career.v_resume_usage to career_reader;
