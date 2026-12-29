-- Fix: CASE expressions with only string literals resolve to text, which Postgres
-- will not assign to an enum column. Cast them to career.verification.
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
            (case when v_company_v = 'verified' then 'verified' else 'inferred' end)::career.verification,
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
          (case when v_match in ('exact', 'created') then 'verified' else 'inferred' end)::career.verification,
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
