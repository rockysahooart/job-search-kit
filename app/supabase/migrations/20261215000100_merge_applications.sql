-- 0017 Merge duplicate applications (the same job saved twice under different company or role wording).
-- Events are append-only, so a merge copies the duplicate's events onto the kept application, moves the
-- other linked rows, and marks the duplicate merged_into_id. The dashboard's reader role no longer sees
-- merged rows, and any later event aimed at a merged row is redirected to the kept one.
set search_path = career, extensions;

alter table applications
  add column if not exists merged_into_id bigint references applications(id),
  add column if not exists merged_at timestamptz;
alter table applications drop constraint if exists applications_not_merged_into_self;
alter table applications add constraint applications_not_merged_into_self check (merged_into_id is null or merged_into_id <> id);

-- reader views are security_invoker, so this hides merged rows on every dashboard page
alter policy reader_select on applications using (merged_into_id is null);

create or replace function career.redirect_merged_event() returns trigger
language plpgsql as $$
declare v_keep bigint;
begin
  select merged_into_id into v_keep from career.applications where id = new.application_id;
  if v_keep is not null then
    new.application_id := v_keep;
  end if;
  return new;
end $$;

drop trigger if exists application_events_redirect_merged on application_events;
create trigger application_events_redirect_merged before insert on application_events
  for each row execute function career.redirect_merged_event();

create or replace function career.merge_application(p_dup bigint, p_keep bigint, p_reason text)
returns void
language plpgsql as $$
begin
  if p_dup = p_keep then raise exception 'cannot merge an application into itself'; end if;
  if not exists (select 1 from career.applications where id = p_keep and merged_into_id is null) then
    raise exception 'kept application % does not exist or is itself merged', p_keep;
  end if;
  if not exists (select 1 from career.applications where id = p_dup and merged_into_id is null) then
    raise exception 'duplicate % does not exist or is already merged', p_dup;
  end if;

  -- copy events, skipping any status the kept application already has within 24 hours
  insert into career.application_events (application_id, event_type, to_status, occurred_at, occurred_at_verification,
                                         verification, source_kind, source_ref, evidence, dedup_key, details)
  select p_keep, e.event_type, e.to_status, e.occurred_at, e.occurred_at_verification, e.verification, e.source_kind,
         e.source_ref, e.evidence, 'merged:' || e.id, e.details
    from career.application_events e
   where e.application_id = p_dup
     and not exists (select 1 from career.application_events k
                      where k.application_id = p_keep and k.to_status is not distinct from e.to_status
                        and abs(extract(epoch from k.occurred_at - e.occurred_at)) < 86400)
  on conflict (dedup_key) do nothing;

  update career.gmail_messages          set application_id = p_keep where application_id = p_dup;
  update career.interviews              set application_id = p_keep where application_id = p_dup;
  update career.recruiter_interactions  set application_id = p_keep where application_id = p_dup;
  update career.assessments             set application_id = p_keep where application_id = p_dup;
  update career.offers                  set application_id = p_keep where application_id = p_dup;
  update career.follow_up_actions       set application_id = p_keep where application_id = p_dup;
  update career.application_queue       set application_id = p_keep where application_id = p_dup;

  -- fill gaps on the kept application from the duplicate
  update career.applications k set
     link = coalesce(k.link, d.link),
     location = coalesce(k.location, d.location),
     source_id = coalesce(k.source_id, d.source_id),
     resume_version_id = coalesce(k.resume_version_id, d.resume_version_id),
     cover_letter = coalesce(k.cover_letter, d.cover_letter),
     cover_letter_kind = coalesce(k.cover_letter_kind, d.cover_letter_kind),
     cover_letter_at = coalesce(k.cover_letter_at, d.cover_letter_at),
     first_seen_at = least(k.first_seen_at, d.first_seen_at)
    from career.applications d
   where k.id = p_keep and d.id = p_dup;

  update career.applications set merged_into_id = p_keep, merged_at = now(),
         notes = concat_ws(E'\n', notes, 'Merged into application ' || p_keep || ': ' || p_reason)
   where id = p_dup;

  perform career.recompute_application(p_keep);
end $$;
