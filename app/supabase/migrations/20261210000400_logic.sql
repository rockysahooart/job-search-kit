-- 0004 logic: status derivation, idempotent Gmail ingest, manual recording,
-- follow-up rules, lookup.

set search_path = career, extensions;

-- ------------------------------------------------------ status derivation
-- applications.status is always recomputed from the event log, so replaying
-- events in any order gives the same answer. Early-stage statuses
-- (researching/started/applied) never override a later-stage one: a stray
-- "thanks for applying" that arrives after a rejection does not reopen it.
create or replace function career.stage_rank(s career.application_status) returns int
language sql immutable as $$
  select case s when 'researching' then 0 when 'started' then 0 when 'applied' then 0 else 1 end
$$;

create or replace function career.recompute_application(p_app bigint) returns void
language plpgsql as $$
declare
  v_status career.application_status;
  v_at timestamptz;
  v_applied record;
  v_first timestamptz;
begin
  select to_status, occurred_at into v_status, v_at
    from career.application_events
   where application_id = p_app and to_status is not null
   order by career.stage_rank(to_status) desc, occurred_at desc, id desc
   limit 1;

  select occurred_at, verification into v_applied
    from career.application_events
   where application_id = p_app and event_type = 'applied'
   order by occurred_at asc, id asc limit 1;

  select min(occurred_at) into v_first from career.application_events where application_id = p_app;

  update career.applications a set
    status = coalesce(v_status, a.status),
    status_at = coalesce(v_at, a.status_at),
    applied_at = coalesce(v_applied.occurred_at, a.applied_at),
    applied_at_verification = case when v_applied.occurred_at is not null then v_applied.verification
                                   else a.applied_at_verification end,
    first_seen_at = least(a.first_seen_at, coalesce(v_first, a.first_seen_at))
  where a.id = p_app;
end $$;

create or replace function career.on_event_insert() returns trigger
language plpgsql as $$
begin
  perform career.recompute_application(new.application_id);
  return null;
end $$;

create trigger application_events_derive after insert on career.application_events
  for each row execute function career.on_event_insert();

-- ---------------------------------------------------------- company upsert
create or replace function career.upsert_company(
  p_name text, p_verification career.verification, p_source career.source_kind,
  p_ref text, p_evidence text default null, p_ats_tenant text default null
) returns bigint
language plpgsql as $$
declare
  v_id bigint;
  v_norm text := career.norm_company(p_name);
begin
  if v_norm is null then return null; end if;
  select company_id into v_id from career.company_aliases where alias_norm = v_norm;
  if v_id is null then
    select id into v_id from career.companies where name_norm = v_norm;
  end if;
  if v_id is null then
    insert into career.companies (name, verification, source_kind, source_ref, evidence)
    values (btrim(p_name), p_verification, p_source, p_ref, left(p_evidence, 300))
    on conflict (name_norm) do update set name = career.companies.name
    returning id into v_id;
  elsif p_verification = 'verified' then
    -- upgrade an inferred company once a source names it
    update career.companies set verification = 'verified', source_ref = coalesce(source_ref, p_ref),
           evidence = coalesce(evidence, left(p_evidence, 300))
     where id = v_id and verification <> 'verified';
  end if;
  if career.norm_company(p_ats_tenant) is not null and career.norm_company(p_ats_tenant) <> v_norm then
    insert into career.company_aliases (alias_norm, company_id, alias_kind, verification, source_ref)
    values (career.norm_company(p_ats_tenant), v_id, 'ats_tenant', 'inferred', p_ref)
    on conflict (alias_norm) do nothing;
  end if;
  return v_id;
end $$;

-- ------------------------------------------------------ gmail ingest
-- Idempotent: keyed on the Gmail message id. Running the same payload twice
-- changes nothing except gmail_messages.ingest_count / last_run_id.
--
-- p (one message, built by scripts/gmail_sync.py):
--   message_id, thread_id, internal_ms, from_address, from_name, subject,
--   snippet, label_ids[], view_url, classification, classifier, confidence,
--   company, company_v, company_evidence, ats_tenant,
--   role, role_v, role_evidence, req_id,
--   interview {type, scheduled_at, scheduled_v}, contact {name, email, role}
create or replace function career.ingest_gmail_message(p jsonb, p_run bigint, p_mailbox text)
returns jsonb
language plpgsql as $$
declare
  v_mid text := p->>'message_id';
  v_at timestamptz := to_timestamp((p->>'internal_ms')::bigint / 1000.0);
  v_class career.gmail_class := coalesce(p->>'classification', 'needs_review')::career.gmail_class;
  v_ref text := 'gmail:' || (p->>'message_id');
  v_new boolean;
  v_company bigint;
  v_app bigint;
  v_app_new boolean := false;
  v_match text := 'none';
  v_role text := nullif(btrim(p->>'role'), '');
  v_role_norm text := coalesce(career.norm_role(nullif(btrim(p->>'role'), '')), '');
  v_company_v career.verification := coalesce(p->>'company_v', 'unknown')::career.verification;
  v_role_v career.verification := case when v_role is null then 'unknown'
                                       else coalesce(p->>'role_v', 'inferred')::career.verification end;
  v_event_type career.event_type;
  v_to_status career.application_status;
  v_event_id bigint;
  v_contact bigint;
  v_evidence text := left(coalesce(p->>'role_evidence', p->>'company_evidence', p->>'subject'), 300);
begin
  if v_mid is null or p->>'thread_id' is null or p->>'internal_ms' is null then
    raise exception 'ingest_gmail_message: message_id, thread_id and internal_ms are required';
  end if;

  v_new := not exists (select 1 from career.gmail_messages where message_id = v_mid);

  insert into career.gmail_messages as g
    (message_id, thread_id, mailbox, internal_at, from_address, from_name, from_domain, subject, snippet,
     label_ids, view_url, classification, classifier, confidence, extracted, first_run_id, last_run_id)
  values
    (v_mid, p->>'thread_id', p_mailbox, v_at, lower(p->>'from_address'), p->>'from_name',
     lower(split_part(p->>'from_address', '@', 2)), p->>'subject', left(p->>'snippet', 500),
     coalesce(array(select jsonb_array_elements_text(p->'label_ids')), '{}'), p->>'view_url',
     v_class, coalesce(p->>'classifier', 'unknown'), (p->>'confidence')::numeric,
     p - array['message_id','thread_id','internal_ms','from_address','from_name','subject','snippet','label_ids','view_url'],
     p_run, p_run)
  on conflict (message_id) do update set
     classification = excluded.classification,
     classifier     = excluded.classifier,
     confidence     = excluded.confidence,
     extracted      = excluded.extracted,
     label_ids      = excluded.label_ids,
     last_run_id    = excluded.last_run_id,
     ingest_count   = g.ingest_count + 1;

  if v_class in ('job_alert', 'unrelated') then
    return jsonb_build_object('message', case when v_new then 'new' else 'seen' end, 'result', 'skipped');
  end if;

  if v_class = 'needs_review' or nullif(btrim(p->>'company'), '') is null then
    return jsonb_build_object('message', case when v_new then 'new' else 'seen' end, 'result', 'needs_review');
  end if;

  v_company := career.upsert_company(p->>'company', v_company_v, 'gmail', v_ref, p->>'company_evidence', p->>'ats_tenant');
  update career.gmail_messages set company_id = v_company where message_id = v_mid;

  -- contact (skip automated senders)
  if p ? 'contact' and nullif(p->'contact'->>'email', '') is not null
     and lower(p->'contact'->>'email') !~ '(no-?reply|donotreply|do-not-reply|notifications?|talent-?acquisition|careers?|jobs?|recruiting|myworkday|greenhouse|lever\.co|ashbyhq|icims)' then
    insert into career.contacts (full_name, email, company_id, role, verification, source_kind, source_ref)
    values (p->'contact'->>'name', lower(p->'contact'->>'email'), v_company, p->'contact'->>'role', 'verified', 'gmail', v_ref)
    on conflict (email) do update set full_name = coalesce(career.contacts.full_name, excluded.full_name),
                                      company_id = coalesce(career.contacts.company_id, excluded.company_id)
    returning id into v_contact;
  end if;

  -- recruiter outreach about a role I have not applied to: an interaction, not an application
  if v_class = 'recruiter_outreach' then
    select id into v_app from career.applications where company_id = v_company and v_role_norm <> '' and role_norm = v_role_norm;
    insert into career.recruiter_interactions
      (contact_id, company_id, application_id, direction, channel, occurred_at, summary, role_discussed,
       gmail_message_id, verification, source_kind, source_ref)
    values (v_contact, v_company, v_app, 'inbound', 'email', v_at, left(p->>'subject', 300), v_role,
            v_mid, 'verified', 'gmail', v_ref)
    on conflict (gmail_message_id) do nothing;
    update career.gmail_messages set application_id = v_app where message_id = v_mid;
    return jsonb_build_object('message', case when v_new then 'new' else 'seen' end, 'result', 'recruiter_interaction',
                              'company_id', v_company);
  end if;

  -- ---- match an application: exact (company, role) first
  select id into v_app from career.applications where company_id = v_company and role_norm = v_role_norm;
  if v_app is not null then
    v_match := 'exact';
  elsif v_role_norm <> '' then
    -- adopt a role-unknown application at this company seen within 120 days
    select id into v_app from career.applications
     where company_id = v_company and role_norm = ''
       and first_seen_at between v_at - interval '120 days' and v_at + interval '120 days'
     order by abs(extract(epoch from first_seen_at - v_at)) limit 1;
    if v_app is not null then
      update career.applications
         set role_title = v_role,
             field_provenance = field_provenance || jsonb_build_object('role_title',
               jsonb_build_object('v', v_role_v, 'ref', v_ref, 'how', 'later message named the role'))
       where id = v_app;
      v_match := 'adopted_unknown_role';
    end if;
  else
    -- role unknown: attach to this company's application active within 120 days
    select id into v_app from career.applications
     where company_id = v_company
       and first_seen_at <= v_at + interval '1 day'
       and coalesce(status_at, first_seen_at) >= v_at - interval '120 days'
     order by first_seen_at desc limit 1;
    if v_app is not null then v_match := 'company_recent'; end if;
  end if;

  if v_app is null then
    insert into career.applications
      (company_id, role_title, status, first_seen_at, origin, verification, source_ref, evidence, field_provenance)
    values (v_company, v_role, 'researching', v_at, 'gmail',
            case when v_company_v = 'verified' then 'verified' else 'inferred' end,
            v_ref, v_evidence,
            jsonb_build_object(
              'company', jsonb_build_object('v', v_company_v, 'ref', v_ref, 'quote', left(p->>'company_evidence', 200)),
              'role_title', jsonb_build_object('v', v_role_v, 'ref', v_ref, 'quote', left(p->>'role_evidence', 200)),
              'req_id', jsonb_build_object('value', p->>'req_id', 'v', case when p->>'req_id' is null then 'unknown' else 'verified' end)))
    on conflict (company_id, role_norm) do nothing
    returning id into v_app;
    if v_app is null then
      select id into v_app from career.applications where company_id = v_company and role_norm = v_role_norm;
      v_match := 'exact';
    else
      v_app_new := true;
      v_match := 'created';
    end if;
  end if;

  update career.gmail_messages set application_id = v_app where message_id = v_mid;

  -- ---- event
  select e.t::career.event_type, e.s::career.application_status into v_event_type, v_to_status
  from (values
    ('application_confirmation', 'applied', 'applied'),
    ('rejection', 'rejected', 'rejected'),
    ('interview_invite', 'interview_scheduled', 'interviewing'),
    ('recruiter_screen', 'recruiter_screen', 'recruiter_screen'),
    ('assessment', 'assessment_sent', 'assessment'),
    ('offer', 'offer', 'offer'),
    ('status_update', 'status_update', null),
    ('incomplete_application', 'started', 'started'),
    ('withdrawal', 'withdrawn', 'withdrawn')
  ) as e(c, t, s) where e.c = v_class::text;

  insert into career.application_events
    (application_id, event_type, to_status, occurred_at, occurred_at_verification, verification,
     source_kind, source_ref, evidence, dedup_key, details)
  values (v_app, v_event_type, v_to_status, v_at, 'verified',
          case when v_match in ('exact', 'created') then 'verified' else 'inferred' end,
          'gmail', v_ref, left(p->>'subject', 300), v_ref,
          jsonb_build_object('match', v_match, 'classifier', p->>'classifier', 'confidence', p->>'confidence',
                             'thread_id', p->>'thread_id'))
  on conflict (dedup_key) do nothing
  returning id into v_event_id;

  -- ---- side tables
  if v_class in ('interview_invite', 'recruiter_screen') then
    insert into career.interviews (application_id, interview_type, scheduled_at, status, gmail_message_id,
                                   verification, source_kind, source_ref, evidence)
    values (v_app,
            coalesce(p->'interview'->>'type', case when v_class = 'recruiter_screen' then 'recruiter_screen' else 'unknown' end),
            (p->'interview'->>'scheduled_at')::timestamptz,
            case when p->'interview'->>'scheduled_at' is null then 'requested' else 'scheduled' end,
            v_mid, coalesce(p->'interview'->>'scheduled_v', 'inferred')::career.verification, 'gmail', v_ref,
            left(p->>'subject', 300))
    on conflict (gmail_message_id) do nothing;
  elsif v_class = 'assessment' then
    insert into career.assessments (application_id, kind, sent_at, status, gmail_message_id, verification, source_kind, source_ref, evidence)
    values (v_app, coalesce(p->'assessment'->>'kind', 'unknown'), v_at, 'sent', v_mid, 'verified', 'gmail', v_ref, left(p->>'subject', 300))
    on conflict (gmail_message_id) do nothing;
  elsif v_class = 'offer' then
    insert into career.offers (application_id, received_at, status, gmail_message_id, verification, source_kind, source_ref)
    values (v_app, v_at, 'pending', v_mid, 'verified', 'gmail', v_ref)
    on conflict (gmail_message_id) do nothing;
  end if;

  if v_contact is not null then
    insert into career.recruiter_interactions
      (contact_id, company_id, application_id, direction, channel, occurred_at, summary, role_discussed,
       gmail_message_id, verification, source_kind, source_ref)
    values (v_contact, v_company, v_app, 'inbound', 'email', v_at, left(p->>'subject', 300), v_role,
            v_mid, 'verified', 'gmail', v_ref)
    on conflict (gmail_message_id) do nothing;
  end if;

  return jsonb_build_object(
    'message', case when v_new then 'new' else 'seen' end,
    'result', 'application',
    'application_id', v_app,
    'application', case when v_app_new then 'created' else 'matched' end,
    'match', v_match,
    'event', case when v_event_id is null then 'exists' else 'created' end);
end $$;

-- ------------------------------------------------- manual / CSV recording
-- "Record this application and the resume version used."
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
          case when v_resume is null then 'unknown' else 'verified' end,
          p_source, 'verified', v_ref, coalesce(p_applied_at, now()))
  on conflict (company_id, role_norm) do update set
     link = coalesce(excluded.link, career.applications.link),
     location = coalesce(excluded.location, career.applications.location),
     notes = coalesce(excluded.notes, career.applications.notes),
     source_id = coalesce(excluded.source_id, career.applications.source_id),
     resume_version_id = coalesce(excluded.resume_version_id, career.applications.resume_version_id),
     resume_verification = case when excluded.resume_version_id is not null then 'verified'
                                else career.applications.resume_verification end
  returning id into v_app;

  if p_status is not null then
    insert into career.application_events (application_id, event_type, to_status, occurred_at, verification,
                                           source_kind, source_ref, evidence, dedup_key)
    values (v_app, case p_status when 'applied' then 'applied' when 'researching' then 'recorded' else 'status_update' end::career.event_type,
            p_status, coalesce(p_applied_at, now()), 'verified', p_source, v_ref,
            'recorded: ' || p_company || ' / ' || coalesce(p_role, 'role unknown'),
            coalesce(p_dedup_key, v_ref || ':' || v_app || ':' || p_status))
    on conflict (dedup_key) do nothing;
  end if;
  return v_app;
end $$;

-- Append a status change from a non-Gmail source (a call, a LinkedIn message).
create or replace function career.add_event(
  p_application_id bigint, p_event career.event_type, p_to_status career.application_status,
  p_occurred_at timestamptz, p_evidence text, p_source career.source_kind default 'manual',
  p_source_ref text default null, p_verification career.verification default 'verified'
) returns bigint
language plpgsql as $$
declare
  v_ref text := coalesce(p_source_ref, 'manual:' || gen_random_uuid());
  v_id bigint;
begin
  insert into career.application_events (application_id, event_type, to_status, occurred_at, verification,
                                         source_kind, source_ref, evidence, dedup_key)
  values (p_application_id, p_event, p_to_status, p_occurred_at, p_verification, p_source, v_ref, p_evidence,
          v_ref || ':' || p_event)
  on conflict (dedup_key) do nothing
  returning id into v_id;
  return v_id;
end $$;

-- ------------------------------------------------------- follow-up rules
-- Idempotent (rule_key). Only looks at the last 60 days, so years-old
-- applications from the Gmail backfill do not flood the list.
create or replace function career.refresh_follow_ups(p_today date default current_date)
returns integer
language plpgsql as $$
declare n int := 0; k int;
begin
  -- applied, no news for 10 days
  insert into career.follow_up_actions (application_id, action_type, due_on, created_by, rule_key, notes)
  select a.id, 'status_check', greatest(a.status_at::date + 10, p_today - 7), 'rule', 'no_reply_10d',
         'No reply 10 days after applying. Check the portal or send a short status note (draft only; never sent automatically).'
    from career.applications a
   where a.status = 'applied' and a.status_at >= p_today - 60 and a.status_at < p_today - 10
  on conflict (application_id, rule_key) where rule_key is not null do nothing;
  get diagnostics k = row_count; n := n + k;

  -- thank-you note within a day of a scheduled interview
  insert into career.follow_up_actions (application_id, action_type, due_on, created_by, rule_key, notes)
  select i.application_id, 'thank_you_note', i.scheduled_at::date + 1, 'rule', 'thank_you:' || i.id,
         'Send a thank-you note after the interview.'
    from career.interviews i
   where i.scheduled_at between p_today - 7 and p_today + 14 and i.status in ('scheduled', 'completed')
  on conflict (application_id, rule_key) where rule_key is not null do nothing;
  get diagnostics k = row_count; n := n + k;

  -- interview requested but no time yet
  insert into career.follow_up_actions (application_id, action_type, due_on, created_by, rule_key, notes)
  select i.application_id, 'recruiter_reply', i.created_at::date + 1, 'rule', 'schedule_interview:' || i.id,
         'Interview requested without a confirmed time. Reply with availability.'
    from career.interviews i
    join career.gmail_messages g on g.message_id = i.gmail_message_id
   where i.status = 'requested' and g.internal_at >= p_today - 21
  on conflict (application_id, rule_key) where rule_key is not null do nothing;
  get diagnostics k = row_count; n := n + k;

  -- assessments due
  insert into career.follow_up_actions (application_id, action_type, due_on, created_by, rule_key, notes)
  select s.application_id, 'submit_assessment', coalesce(s.due_at::date, s.sent_at::date + 5), 'rule', 'assessment:' || s.id,
         'Assessment outstanding.'
    from career.assessments s
   where s.status in ('sent', 'in_progress') and coalesce(s.sent_at, s.created_at) >= p_today - 30
  on conflict (application_id, rule_key) where rule_key is not null do nothing;
  get diagnostics k = row_count; n := n + k;

  -- offers pending
  insert into career.follow_up_actions (application_id, action_type, due_on, created_by, rule_key, notes)
  select o.application_id, 'offer_decision', coalesce(o.decision_deadline, o.received_at::date + 7), 'rule', 'offer:' || o.id,
         'Offer decision pending.'
    from career.offers o
   where o.status in ('pending', 'negotiating')
  on conflict (application_id, rule_key) where rule_key is not null do nothing;
  get diagnostics k = row_count; n := n + k;

  -- close rule-generated follow-ups whose application moved on
  update career.follow_up_actions f set status = 'cancelled', notes = coalesce(f.notes, '') || ' [auto-closed: status changed]'
    from career.applications a
   where f.application_id = a.id and f.status = 'open' and f.created_by = 'rule'
     and f.rule_key = 'no_reply_10d' and a.status <> 'applied';
  return n;
end $$;

-- --------------------------------------------- "have I already applied to X?"
create or replace function career.find_applications(q text)
returns table (application_id bigint, company text, role_title text, status career.application_status,
               applied_at timestamptz, last_activity timestamptz, verification career.verification,
               match_score real)
language sql stable
set search_path = career, extensions, pg_temp
as $$
  select a.id, c.name, a.role_title, a.status, a.applied_at, coalesce(a.status_at, a.first_seen_at),
         a.verification,
         greatest(extensions.similarity(c.name_norm, career.norm_company(q)),
                  extensions.word_similarity(career.norm_company(q), c.name_norm),
                  extensions.word_similarity(lower(q), lower(c.name || ' ' || coalesce(a.role_title, ''))),
                  coalesce((select max(extensions.similarity(al.alias_norm, career.norm_company(q)))
                              from career.company_aliases al where al.company_id = c.id), 0)) as score
    from career.applications a join career.companies c on c.id = a.company_id
   where c.name_norm % career.norm_company(q)
      or career.norm_company(q) <% c.name_norm
      or lower(c.name || ' ' || coalesce(a.role_title, '')) like '%' || lower(q) || '%'
      or exists (select 1 from career.company_aliases al where al.company_id = c.id and al.alias_norm % career.norm_company(q))
   order by score desc, coalesce(a.status_at, a.first_seen_at) desc
   limit 25
$$;

grant execute on all functions in schema career to career_app;
grant execute on function career.find_applications(text), career.stage_rank(career.application_status) to career_reader;
