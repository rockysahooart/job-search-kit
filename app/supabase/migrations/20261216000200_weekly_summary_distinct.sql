-- 0020 Weekly summary counts applications, not events: an application with a Gmail
-- confirmation and a manual record, or a merged duplicate, counts once.
set search_path = career, public;
create or replace view career.v_weekly_summary with (security_invoker = true) as
 SELECT CURRENT_DATE - 7 AS week_start,
    CURRENT_DATE AS week_end,
    ( SELECT count(DISTINCT e.application_id) AS count
           FROM career.application_events e JOIN career.applications a ON a.id = e.application_id
          WHERE e.event_type = 'applied'::event_type AND e.occurred_at >= (CURRENT_DATE - 7) AND a.merged_into_id IS NULL) AS applied,
    ( SELECT count(DISTINCT e.application_id) AS count
           FROM career.application_events e JOIN career.applications a ON a.id = e.application_id
          WHERE e.event_type = 'rejected'::event_type AND e.occurred_at >= (CURRENT_DATE - 7) AND a.merged_into_id IS NULL) AS rejected,
    ( SELECT count(DISTINCT e.application_id) AS count
           FROM career.application_events e JOIN career.applications a ON a.id = e.application_id
          WHERE (e.event_type = ANY (ARRAY['interview_scheduled'::event_type, 'recruiter_screen'::event_type])) AND e.occurred_at >= (CURRENT_DATE - 7) AND a.merged_into_id IS NULL) AS interview_invites,
    ( SELECT count(DISTINCT e.application_id) AS count
           FROM career.application_events e JOIN career.applications a ON a.id = e.application_id
          WHERE e.event_type = 'offer'::event_type AND e.occurred_at >= (CURRENT_DATE - 7) AND a.merged_into_id IS NULL) AS offers,
    ( SELECT count(*) AS count
           FROM recruiter_interactions
          WHERE recruiter_interactions.occurred_at >= (CURRENT_DATE - 7)) AS recruiter_messages,
    ( SELECT count(*) AS count
           FROM interviews
          WHERE interviews.scheduled_at >= now() AND interviews.scheduled_at <= (now() + '7 days'::interval)) AS interviews_next_7d,
    ( SELECT count(*) AS count
           FROM follow_up_actions
          WHERE follow_up_actions.status = 'open'::text AND follow_up_actions.due_on <= CURRENT_DATE) AS follow_ups_due,
    ( SELECT count(*) AS count
           FROM applications
          WHERE applications.status = ANY (ARRAY['applied'::application_status, 'recruiter_screen'::application_status, 'assessment'::application_status, 'interviewing'::application_status, 'offer'::application_status])) AS active_pipeline,
    ( SELECT max(gmail_sync_state.last_success_at) AS max
           FROM gmail_sync_state) AS gmail_last_synced;
