-- Merging two applications that both had the same rule-made follow-up failed on follow_up_rule_uq.
CREATE OR REPLACE FUNCTION career.merge_application(p_dup bigint, p_keep bigint, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
AS $function$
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
  -- a follow-up the kept application already has (same rule) is cancelled, not moved
  update career.follow_up_actions f set status = 'cancelled'
   where f.application_id = p_dup and f.status = 'open'
     and exists (select 1 from career.follow_up_actions k where k.application_id = p_keep and k.rule_key = f.rule_key);
  update career.follow_up_actions f set application_id = p_keep
   where f.application_id = p_dup
     and not exists (select 1 from career.follow_up_actions k where k.application_id = p_keep and k.rule_key = f.rule_key);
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
end $function$;
