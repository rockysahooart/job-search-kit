-- 0005 analytics views. All security_invoker, so they obey the caller's RLS.

set search_path = career, extensions;

-- One row per application with everything a question usually needs.
create or replace view career.v_applications with (security_invoker = true) as
select a.id                                   as application_id,
       c.name                                 as company,
       coalesce(a.role_title, '(role unknown)') as role,
       a.status,
       case when a.status = 'applied' and a.status_at < now() - interval '45 days'
            then 'no_response' else a.status::text end as effective_status,
       a.applied_at,
       a.applied_at_verification,
       a.first_seen_at,
       a.status_at                            as last_status_at,
       s.code                                 as source,
       rv.label                               as resume_version,
       ri.code                                as resume_iteration,
       ri.strategy_family,
       ri.strategy_name,
       a.resume_verification,
       a.origin,
       a.verification,
       a.source_ref,
       a.field_provenance,
       a.link,
       a.folder_path,
       a.notes,
       (select count(*) from career.application_events e where e.application_id = a.id) as event_count,
       (select count(*) from career.interviews i where i.application_id = a.id)        as interview_count
  from career.applications a
  join career.companies c on c.id = a.company_id
  left join career.application_sources s on s.id = a.source_id
  left join career.resume_versions rv on rv.id = a.resume_version_id
  left join career.resume_iterations ri on ri.code = rv.iteration_code;

-- Full timeline, newest first, with the citation for every event.
create or replace view career.v_timeline with (security_invoker = true) as
select e.occurred_at, c.name as company, coalesce(a.role_title, '(role unknown)') as role,
       e.event_type, e.to_status, e.verification, e.source_kind, e.source_ref, e.evidence,
       e.details->>'match' as match, g.view_url, a.id as application_id, e.id as event_id
  from career.application_events e
  join career.applications a on a.id = e.application_id
  join career.companies c on c.id = a.company_id
  left join career.gmail_messages g on 'gmail:' || g.message_id = e.source_ref;

-- Rejections with the month they arrived (the user's time zone).
create or replace view career.v_rejections with (security_invoker = true) as
select date_trunc('month', e.occurred_at at time zone career.tz())::date as month,
       e.occurred_at, c.name as company, coalesce(a.role_title, '(role unknown)') as role,
       a.applied_at, e.verification, e.source_ref, g.view_url, a.id as application_id
  from career.application_events e
  join career.applications a on a.id = e.application_id
  join career.companies c on c.id = a.company_id
  left join career.gmail_messages g on 'gmail:' || g.message_id = e.source_ref
 where e.event_type = 'rejected';

create or replace view career.v_rejections_by_month with (security_invoker = true) as
select month, count(*) as rejections, count(distinct application_id) as applications
  from career.v_rejections group by month order by month desc;

-- Applications and outcomes per month applied/first seen.
create or replace view career.v_monthly_activity with (security_invoker = true) as
with m as (
  select date_trunc('month', coalesce(applied_at, first_seen_at) at time zone career.tz())::date as month, a.*
    from career.applications a
)
select month,
       count(*)                                                        as applications,
       count(*) filter (where status = 'rejected')                     as rejected,
       count(*) filter (where status in ('recruiter_screen','assessment','interviewing','offer','accepted')
                         or exists (select 1 from career.interviews i where i.application_id = m.id)) as reached_interview,
       count(*) filter (where status in ('offer','accepted'))           as offers
  from m group by month order by month desc;

-- Which resume strategy produces interviews. Applications without a recorded
-- resume version are grouped as "unknown" (every Gmail-reconstructed one).
create or replace view career.v_resume_strategy_performance with (security_invoker = true) as
with base as (
  select coalesce(ri.strategy_family, '?')       as strategy_family,
         coalesce(ri.strategy_name, 'unknown (no resume version recorded)') as strategy_name,
         coalesce(ri.code, '?')                  as iteration,
         a.id, a.status,
         exists (select 1 from career.interviews i where i.application_id = a.id)
           or a.status in ('recruiter_screen','assessment','interviewing','offer','accepted') as got_interview,
         exists (select 1 from career.application_events e where e.application_id = a.id
                  and e.event_type not in ('recorded','started','applied','acknowledged')) as got_response
    from career.applications a
    left join career.resume_versions rv on rv.id = a.resume_version_id
    left join career.resume_iterations ri on ri.code = rv.iteration_code
   where a.status <> 'researching' or a.applied_at is not null
)
select strategy_family, strategy_name, iteration,
       count(*)                                               as applications,
       count(*) filter (where got_response)                   as responses,
       count(*) filter (where got_interview)                  as interviews,
       count(*) filter (where status = 'rejected')            as rejections,
       count(*) filter (where status in ('offer','accepted')) as offers,
       round(100.0 * count(*) filter (where got_interview) / nullif(count(*), 0), 1) as interview_rate_pct,
       case when count(*) < 10 then 'too few applications to compare (<10)' else null end as caveat
  from base
 group by rollup ((strategy_family, strategy_name), iteration)
 order by strategy_family nulls last, iteration nulls first;

-- Follow-ups due: open actions due within 3 days (rules run first via
-- career.refresh_follow_ups()).
create or replace view career.v_follow_ups_due with (security_invoker = true) as
select f.id as follow_up_id, f.due_on, f.action_type, c.name as company,
       coalesce(a.role_title, '(role unknown)') as role, a.status, a.status_at,
       f.notes, f.rule_key, a.id as application_id,
       (f.due_on < current_date) as overdue
  from career.follow_up_actions f
  left join career.applications a on a.id = f.application_id
  left join career.companies c on c.id = a.company_id
 where f.status = 'open' and f.due_on <= current_date + 3
 order by f.due_on;

-- Everything that is not verified, so it can be reviewed.
create or replace view career.v_needs_review with (security_invoker = true) as
select 'gmail_message' as kind, g.message_id as ref, g.internal_at as at, g.subject as detail,
       g.classification::text as status, 'classifier: ' || g.classifier as reason
  from career.gmail_messages g where g.classification = 'needs_review'
union all
select 'application', a.id::text, a.first_seen_at, c.name || ' / ' || coalesce(a.role_title, '(role unknown)'),
       a.verification::text,
       concat_ws('; ', case when a.verification <> 'verified' then 'application not verified' end,
                       case when a.role_title is null then 'role unknown' end,
                       case when a.field_provenance->'role_title'->>'v' = 'inferred' then 'role inferred' end,
                       case when a.applied_at is null then 'applied date unknown' end)
  from career.applications a join career.companies c on c.id = a.company_id
 where a.verification <> 'verified' or a.role_title is null
    or a.field_provenance->'role_title'->>'v' = 'inferred'
union all
select 'event', e.id::text, e.occurred_at, e.evidence, e.verification::text, 'match: ' || coalesce(e.details->>'match', '?')
  from career.application_events e where e.verification <> 'verified';

-- Weekly report: one row of headline numbers for the last 7 days.
create or replace view career.v_weekly_summary with (security_invoker = true) as
select current_date - 7 as week_start, current_date as week_end,
  (select count(*) from career.application_events where event_type = 'applied' and occurred_at >= current_date - 7) as applied,
  (select count(*) from career.application_events where event_type = 'rejected' and occurred_at >= current_date - 7) as rejected,
  (select count(*) from career.application_events where event_type in ('interview_scheduled','recruiter_screen') and occurred_at >= current_date - 7) as interview_invites,
  (select count(*) from career.application_events where event_type = 'offer' and occurred_at >= current_date - 7) as offers,
  (select count(*) from career.recruiter_interactions where occurred_at >= current_date - 7) as recruiter_messages,
  (select count(*) from career.interviews where scheduled_at between now() and now() + interval '7 days') as interviews_next_7d,
  (select count(*) from career.follow_up_actions where status = 'open' and due_on <= current_date) as follow_ups_due,
  (select count(*) from career.applications where status in ('applied','recruiter_screen','assessment','interviewing','offer')) as active_pipeline,
  (select max(last_success_at) from career.gmail_sync_state) as gmail_last_synced;

create or replace view career.v_pipeline with (security_invoker = true) as
select effective_status as status, count(*) as applications
  from career.v_applications group by effective_status
 order by array_position(array['researching','started','applied','recruiter_screen','assessment','interviewing',
                               'offer','accepted','rejected','withdrawn','no_response'], effective_status);

create or replace view career.v_resume_iterations with (security_invoker = true) as
select ri.code, ri.strategy_family, ri.strategy_name, ri.name, ri.status, ri.figma_page, ri.export_paths,
       (select count(*) from career.resume_versions v where v.iteration_code = ri.code) as versions,
       (select count(*) from career.applications a join career.resume_versions v on v.id = a.resume_version_id
         where v.iteration_code = ri.code) as applications
  from career.resume_iterations ri order by ri.code;

do $$
declare v record;
begin
  for v in select viewname from pg_views where schemaname = 'career' loop
    execute format('grant select on career.%I to career_app, career_reader', v.viewname);
    execute format('revoke all on career.%I from public, anon, authenticated', v.viewname);
  end loop;
end $$;
