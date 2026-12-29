-- 0016 (supersedes 0015) Guard against duplicate events. Recording the same application again used to add a second
-- identical event (the default dedup key held the recording time). Now an event is skipped when the
-- application already has that status within 24 hours (older date-only events sit at
-- midnight UTC, so a calendar-day match would miss them), and the default key is stable.
set search_path = career, extensions;

create or replace function career.record_application(
  p_company text, p_role text, p_applied_at timestamptz default now(),
  p_resume_label text default null, p_source_code text default null, p_link text default null,
  p_location text default null, p_notes text default null, p_dedup_key text default null,
  p_status career.application_status default 'applied',
  p_source career.source_kind default 'manual', p_source_ref text default null
) returns bigint
language plpgsql as $$
declare
  v_company bigint;
  v_app bigint;
  v_resume bigint;
  v_source smallint;
  v_ref text := coalesce(p_source_ref, 'manual:' || to_char(now(), 'YYYY-MM-DD"T"HH24:MI:SS'));
begin
  v_company := career.upsert_company(p_company, 'verified', p_source, v_ref, 'recorded by the user');
  if p_resume_label is not null then
    select id into v_resume from career.resume_versions where label = p_resume_label;
    if v_resume is null then
      raise exception 'Unknown resume version label: %', p_resume_label;
    end if;
  end if;
  if p_source_code is not null then
    select id into v_source from career.application_sources where code = p_source_code;
  end if;

  insert into career.applications
    (company_id, role_title, link, location, notes, source_id, resume_version_id, resume_verification,
     origin, verification, source_ref, first_seen_at)
  values (v_company, p_role, p_link, p_location, p_notes, v_source, v_resume,
          (case when v_resume is null then 'unknown' else 'verified' end)::career.verification,
          p_source, 'verified', v_ref, coalesce(p_applied_at, now()))
  on conflict (company_id, role_norm) do update set
     link = coalesce(excluded.link, career.applications.link),
     location = coalesce(excluded.location, career.applications.location),
     notes = coalesce(excluded.notes, career.applications.notes),
     source_id = coalesce(excluded.source_id, career.applications.source_id),
     resume_version_id = coalesce(excluded.resume_version_id, career.applications.resume_version_id),
     resume_verification = case when excluded.resume_version_id is not null then 'verified'::career.verification
                                else career.applications.resume_verification end
  returning id into v_app;

  if p_status is not null and not exists (
       select 1 from career.application_events e
        where e.application_id = v_app and e.to_status = p_status
          and abs(extract(epoch from e.occurred_at - coalesce(p_applied_at, now()))) < 86400) then
    insert into career.application_events (application_id, event_type, to_status, occurred_at, verification,
                                           source_kind, source_ref, evidence, dedup_key)
    values (v_app, case p_status when 'applied' then 'applied' when 'researching' then 'recorded' else 'status_update' end::career.event_type,
            p_status, coalesce(p_applied_at, now()), 'verified', p_source, v_ref,
            'recorded: ' || p_company || ' / ' || coalesce(p_role, 'role unknown'),
            coalesce(p_dedup_key, 'event:' || v_app || ':' || p_status || ':'
                     || ((coalesce(p_applied_at, now()) at time zone career.tz())::date)::text))
    on conflict (dedup_key) do nothing;
  end if;
  return v_app;
end $$;

grant execute on function career.record_application to career_app;
