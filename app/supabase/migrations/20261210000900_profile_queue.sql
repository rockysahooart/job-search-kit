-- 0009 candidate profile, approved answers, application queue, platform
-- workflows, private resume files, job feed sources.
--
-- The profile is structured data seeded from the fact-checked resume content
-- (config/profile.json) by scripts/settings.py, so application forms are
-- filled from rows, not re-extracted from PDFs. Personal values are never
-- written into migrations.

set search_path = career, extensions;

-- ------------------------------------------------------- candidate profile
create table candidate_profile (
  id                    smallint primary key default 1 check (id = 1),   -- exactly one row
  full_name             text not null,
  preferred_name        text,
  email                 text,
  phone                 text,
  city                  text,
  state                 text,
  country               text default 'United States',
  linkedin_url          text,
  portfolio_url         text,
  work_authorization    text,          -- verbatim from the resume source
  requires_sponsorship  boolean,
  willing_to_relocate   boolean,       -- null = not stated; ask
  work_modes            text[] not null default '{}',
  desired_titles        text[] not null default '{}',
  salary_expectation    text,          -- null = not stated; ask
  earliest_start        text,          -- null = not stated; ask
  source_ref            text not null, -- e.g. config/profile.json
  verification          verification not null default 'verified',
  field_provenance      jsonb not null default '{}',
  updated_at            timestamptz not null default now()
);

create table profile_experience (
  id               bigint generated always as identity primary key,
  key              text not null unique,           -- acme, globex ...
  kind             text not null check (kind in ('employment', 'contract', 'consulting', 'independent')),
  title            text not null,
  organization     text not null,                  -- employer of record
  client           text,                           -- the client, when employed through an agency
  location         text,
  start_month      date not null,                  -- first of month
  end_month        date,                           -- null = present
  employment_type  text,                           -- Full-time, Contract, Consultant, Independent
  description      text,                           -- short role description for "describe your role" fields
  bullets          jsonb not null default '[]',    -- [{"id": "acme.1", "text": "..."}]
  sort_order       smallint not null default 0,
  source_ref       text not null,
  verification     verification not null default 'verified',
  updated_at       timestamptz not null default now()
);

create table profile_education (
  id           bigint generated always as identity primary key,
  key          text not null unique,
  institution  text not null,
  degree       text not null,
  field        text,
  location     text,
  start_month  date,
  end_month    date,
  source_ref   text not null,
  verification verification not null default 'verified'
);

create table profile_certifications (
  id           bigint generated always as identity primary key,
  key          text not null unique,
  name         text not null,
  issuer       text not null,
  start_month  date,
  end_month    date,
  in_progress  boolean not null default false,
  source_ref   text not null,
  verification verification not null default 'verified'
);

create table profile_skills (
  key          text primary key,
  category     text not null,
  items        text[] not null,
  source_ref   text not null
);

-- Reusable answers to application questions. Only status = 'approved' may be
-- filled automatically. Sensitive ones are never filled by automation.
create table approved_answers (
  id              bigint generated always as identity primary key,
  question_key    text not null unique,         -- work_authorization, sponsorship, why_company ...
  question_examples text[] not null default '{}',  -- phrasings this answers
  answer_text     text,
  answer_options  jsonb,                        -- for selects: {"yes_no": "No"}
  status          text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  sensitive       boolean not null default false,  -- EEO, disability, veteran, legal attestations
  human_only      boolean not null default false,  -- always left for the user
  source_ref      text,
  approved_at     timestamptz,
  approved_note   text,
  notes           text,
  updated_at      timestamptz not null default now(),
  constraint approved_answers_approval check (status <> 'approved' or approved_at is not null),
  constraint approved_answers_sensitive check (not sensitive or human_only)
);

-- ------------------------------------------------------- private resume files
-- Files live in the database (bytea) so they inherit RLS and are served only
-- through the authenticated server route. ~150 KB each; the free tier has 500 MB.
create table resume_files (
  id               bigint generated always as identity primary key,
  resume_version_id bigint not null references resume_versions(id),
  format           text not null check (format in ('pdf', 'docx', 'txt')),
  filename         text not null,
  mime_type        text not null,
  bytes            bytea not null,
  sha256           text not null,
  size_bytes       integer generated always as (octet_length(bytes)) stored,
  source_path      text not null,
  uploaded_at      timestamptz not null default now(),
  constraint resume_files_uq unique (resume_version_id, format, sha256)
);

-- ----------------------------------------------------------- job feed
create table job_feed_sources (
  id               smallint generated always as identity primary key,
  code             text not null unique,
  name             text not null,
  kind             text not null check (kind in ('public_api', 'ats_board_api', 'rss', 'manual')),
  endpoint         text,
  enabled          boolean not null default false,
  terms_note       text,            -- why this access is permitted
  min_interval_min integer not null default 360,
  last_fetched_at  timestamptz,
  last_status      text,
  last_error       text,
  created_at       timestamptz not null default now()
);

-- ---------------------------------------------------------- application queue
create table application_queue (
  id                 bigint generated always as identity primary key,
  job_posting_id     bigint references job_postings(id),
  company_id         bigint not null references companies(id),
  role_title         text not null,
  apply_url          text,
  platform           text check (platform in ('workday', 'greenhouse', 'lever', 'ashby', 'icims', 'smartrecruiters',
                                              'successfactors', 'oracle', 'linkedin', 'other', 'unknown')),
  req_id             text,
  stage              text not null default 'selected' check (stage in (
                       'selected',            -- picked from the feed
                       'duplicate_checked',   -- find_applications ran; result in duplicate_check
                       'resume_selected',     -- an APPROVED resume version chosen
                       'materials_ready',     -- answers/cover letter prepared
                       'in_browser',          -- the agent is filling the form
                       'awaiting_review',     -- stopped before submit; user reviews
                       'submitted',           -- user approved and submission confirmed
                       'abandoned', 'blocked')),
  duplicate_check    jsonb,
  resume_version_id  bigint references resume_versions(id),
  materials          jsonb not null default '{}',   -- {"answers": [...], "cover_letter": "..."}
  review_packet      jsonb,                         -- what the user sees before approving submit
  unanswered         jsonb not null default '[]',
  needs_user         jsonb not null default '[]',   -- auth, CAPTCHA, EEO, attestations
  application_id     bigint references applications(id),
  submitted_at       timestamptz,
  confirmation_ref   text,                          -- confirmation number / page text / gmail message id
  notes              text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create unique index application_queue_open_uq on application_queue (company_id, career.norm_role(role_title))
  where stage not in ('submitted', 'abandoned');

-- Audit trail of every browser-assisted step (append-only).
create table application_queue_events (
  id          bigint generated always as identity primary key,
  queue_id    bigint not null references application_queue(id),
  at          timestamptz not null default now(),
  actor       text not null check (actor in ('user', 'agent', 'rule', 'native_autofill')),
  step        text not null,
  outcome     text not null check (outcome in ('ok', 'skipped', 'needs_user', 'error')),
  details     jsonb not null default '{}'
);

-- Deterministic field maps per platform, refined after each run.
create table platform_workflows (
  platform        text primary key,
  version         integer not null default 1,
  status          text not null default 'draft' check (status in ('draft', 'tested', 'reliable')),
  native_autofill text,                       -- what the platform fills on its own
  steps           jsonb not null default '[]',
  field_map       jsonb not null default '{}', -- label pattern -> profile path / answer key
  human_steps     jsonb not null default '[]',
  notes           text,
  last_tested_at  timestamptz,
  updated_at      timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['candidate_profile','profile_experience','approved_answers','application_queue','platform_workflows']
  loop
    execute format('create trigger %I_touch before update on career.%I for each row execute function career.touch_updated_at()', t, t);
  end loop;
end $$;
create trigger application_queue_events_no_update before update or delete on application_queue_events
  for each row execute function career.forbid_mutation();

-- A queue item may only use an approved resume, and may only become
-- 'submitted' with a confirmation reference.
create or replace function career.queue_guard() returns trigger language plpgsql as $$
begin
  if new.resume_version_id is not null and new.stage in ('resume_selected','materials_ready','in_browser','awaiting_review','submitted')
     and not exists (select 1 from career.resume_versions v join career.resume_iterations i on i.code = v.iteration_code
                      where v.id = new.resume_version_id and i.status = 'approved') then
    raise exception 'Queue item % uses a resume version that is not approved', new.id;
  end if;
  if new.stage = 'submitted' and (new.confirmation_ref is null or new.submitted_at is null) then
    raise exception 'A submitted queue item needs confirmation_ref and submitted_at';
  end if;
  return new;
end $$;
create trigger application_queue_guard before insert or update on application_queue
  for each row execute function career.queue_guard();

-- ------------------------------------------------------------------ security
do $$
declare t text;
begin
  foreach t in array array['candidate_profile','profile_experience','profile_education','profile_certifications',
                           'profile_skills','approved_answers','resume_files','job_feed_sources','application_queue',
                           'application_queue_events','platform_workflows']
  loop
    execute format('alter table career.%I enable row level security', t);
    execute format('revoke all on career.%I from public, anon, authenticated', t);
    execute format('grant select on career.%I to career_reader, career_app', t);
    execute format('create policy reader_select on career.%I for select to career_reader using (true)', t);
    execute format('create policy app_select on career.%I for select to career_app using (true)', t);
    execute format('create policy app_insert on career.%I for insert to career_app with check (true)', t);
    execute format('grant insert on career.%I to career_app', t);
    if t not in ('application_queue_events', 'resume_files') then
      execute format('grant update on career.%I to career_app', t);
      execute format('create policy app_update on career.%I for update to career_app using (true) with check (true)', t);
    end if;
  end loop;
end $$;
grant usage, select on all sequences in schema career to career_app;
grant execute on function career.queue_guard() to career_app;

-- views for the dashboard
create or replace view career.v_application_queue with (security_invoker = true) as
select q.id, q.stage, c.name as company, q.role_title, q.platform, q.apply_url, q.req_id,
       rv.label as resume_version, ri.status as resume_status,
       jsonb_array_length(q.unanswered) as unanswered_count, jsonb_array_length(q.needs_user) as needs_user_count,
       q.duplicate_check, q.application_id, q.submitted_at, q.updated_at
  from career.application_queue q
  join career.companies c on c.id = q.company_id
  left join career.resume_versions rv on rv.id = q.resume_version_id
  left join career.resume_iterations ri on ri.code = rv.iteration_code;

create or replace view career.v_resume_library with (security_invoker = true) as
select ri.code, ri.strategy_family, ri.strategy_name, ri.name, ri.status, ri.figma_file_key, ri.figma_page,
       ri.approved_at, v.id as version_id, v.label, v.kind, v.status as version_status, v.created_at,
       coalesce((select jsonb_object_agg(f.format, jsonb_build_object('id', f.id, 'size', f.size_bytes, 'filename', f.filename))
                   from career.resume_files f where f.resume_version_id = v.id), '{}') as files,
       (select count(*) from career.applications a where a.resume_version_id = v.id) as applications
  from career.resume_iterations ri
  left join career.resume_versions v on v.iteration_code = ri.code
 order by ri.code, v.id;

grant select on career.v_application_queue, career.v_resume_library to career_reader, career_app;
