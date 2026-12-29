-- 0002 tables.
--
-- Provenance columns appear on every fact-bearing table:
--   verification     verified | inferred | unknown for the row as a whole
--   source_kind      where the row came from
--   source_ref       the citation: a Gmail message id, "tracker.csv:row 4", a Figma node id
--   evidence         a short quote or reason (never a whole email body)
--   field_provenance per-field overrides, e.g.
--                    {"role_title": {"v": "inferred", "how": "sender domain", "ref": "gmail:1a17..."}}
-- A row may be 'verified' only when it cites a source (check constraint).

set search_path = career, extensions;

-- ------------------------------------------------------------- companies
create table companies (
  id               bigint generated always as identity primary key,
  name             text not null,
  name_norm        text generated always as (career.norm_company(name)) stored,
  website_domain   text,
  ats_platform     text,                -- workday, greenhouse, lever, ashby, ...
  careers_url      text,
  notes            text,
  verification     verification not null default 'unknown',
  source_kind      source_kind not null,
  source_ref       text,
  evidence         text,
  field_provenance jsonb not null default '{}',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint companies_name_norm_uq unique (name_norm),
  constraint companies_verified_has_source check (verification <> 'verified' or source_ref is not null)
);

-- Other spellings and sender identities that mean the same company:
-- "acme" (acme@myworkday.com) -> Acme Corporation.
create table company_aliases (
  alias_norm   text primary key,
  company_id   bigint not null references companies(id) on delete cascade,
  alias_kind   text not null default 'name' check (alias_kind in ('name', 'ats_tenant', 'email_domain')),
  verification verification not null default 'inferred',
  source_ref   text,
  created_at   timestamptz not null default now()
);

-- ---------------------------------------------------- application sources
create table application_sources (
  id          smallint generated always as identity primary key,
  code        text not null unique,            -- linkedin_easy_apply, company_site, referral, ...
  name        text not null,
  kind        text not null check (kind in ('job_board', 'ats', 'company_site', 'referral', 'recruiter', 'network', 'other')),
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------- job postings
create table job_postings (
  id               bigint generated always as identity primary key,
  company_id       bigint not null references companies(id),
  title            text not null,
  title_norm       text generated always as (career.norm_role(title)) stored,
  location         text,
  work_mode        text check (work_mode in ('remote', 'hybrid', 'onsite', 'unknown')),
  url              text,
  external_job_id  text,                         -- requisition id, e.g. R10442
  source_id        smallint references application_sources(id),
  salary_min       integer,
  salary_max       integer,
  salary_currency  text default 'USD',
  jd_text          text,
  jd_path          text,                         -- applications/<folder>/jd.md
  posted_at        date,
  discovered_at    timestamptz not null default now(),
  posting_status   text not null default 'open' check (posting_status in ('open', 'closed', 'unknown')),
  fit_score        numeric(3,1) check (fit_score between 0 and 5),
  fit_notes        text,
  verification     verification not null default 'unknown',
  source_kind      source_kind not null,
  source_ref       text,
  evidence         text,
  field_provenance jsonb not null default '{}',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint job_postings_verified_has_source check (verification <> 'verified' or source_ref is not null)
);
create unique index job_postings_dedup_uq
  on job_postings (company_id, coalesce(title_norm, ''), coalesce(external_job_id, ''));
create unique index job_postings_url_uq on job_postings (url) where url is not null;

-- ------------------------------------------------------ resume iterations
-- One row per designed resume (A01..D05 and later role-specific ones).
create table resume_iterations (
  code             text primary key check (code ~ '^[A-Za-z0-9][A-Za-z0-9-]{0,39}$'),
  strategy_family  text not null,              -- A, B, C, D (or R for role-specific)
  strategy_name    text not null,              -- "Employment and ATS First"
  name             text not null,              -- "Workday First"
  status           resume_status not null default 'draft_awaiting_approval',
  figma_file_key   text,
  figma_page       text,
  figma_node_id    text,
  content_source   text,                       -- where the text lives
  export_paths     jsonb not null default '{}',-- {"pdf": "...", "docx": "...", "txt": "..."}
  approved_at      timestamptz,
  approved_note    text,                       -- the user's words when approving
  notes            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint resume_iterations_approval check (status <> 'approved' or approved_at is not null)
);

-- A concrete file that was (or will be) sent. Base versions mirror an
-- iteration; tailored versions derive from one for a specific posting.
create table resume_versions (
  id               bigint generated always as identity primary key,
  iteration_code   text not null references resume_iterations(code),
  label            text not null unique,       -- "A01-v1", "C02-acme-sr-product-designer-v1"
  kind             text not null default 'base' check (kind in ('base', 'tailored')),
  parent_version_id bigint references resume_versions(id),
  job_posting_id   bigint references job_postings(id),
  file_pdf         text,
  file_docx        text,
  file_txt         text,
  content_sha256   text,
  git_commit       text,
  figma_node_id    text,
  status           resume_status not null default 'draft_awaiting_approval',
  notes            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- ------------------------------------------------------------- contacts
create table contacts (
  id               bigint generated always as identity primary key,
  full_name        text,
  email            text,
  company_id       bigint references companies(id),
  role             text,                       -- recruiter, hiring manager, coordinator, referrer
  linkedin_url     text,
  notes            text,
  verification     verification not null default 'unknown',
  source_kind      source_kind not null,
  source_ref       text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint contacts_email_uq unique (email),
  constraint contacts_verified_has_source check (verification <> 'verified' or source_ref is not null)
);

-- ---------------------------------------------------------- applications
create table applications (
  id                bigint generated always as identity primary key,
  company_id        bigint not null references companies(id),
  job_posting_id    bigint references job_postings(id),
  role_title        text,                      -- null = role unknown
  role_norm         text generated always as (coalesce(career.norm_role(role_title), '')) stored,
  source_id         smallint references application_sources(id),
  resume_version_id bigint references resume_versions(id),
  resume_verification verification not null default 'unknown',
  status            application_status not null default 'researching',
  status_at         timestamptz,
  applied_at        timestamptz,
  applied_at_verification verification not null default 'unknown',
  first_seen_at     timestamptz not null default now(),
  location          text,
  link              text,
  salary_range      text,
  fit               smallint check (fit between 1 and 5),
  folder_path       text,                      -- applications/YYYY-MM-company-role
  next_step         text,
  next_step_date    date,
  notes             text,
  origin            source_kind not null,      -- how the application first entered the DB
  verification      verification not null default 'unknown',
  source_ref        text,
  evidence          text,
  field_provenance  jsonb not null default '{}',
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint applications_dedup_uq unique (company_id, role_norm),
  constraint applications_verified_has_source check (verification <> 'verified' or source_ref is not null)
);
create index applications_status_idx on applications (status);

-- Append-only history. Every status change is an event; applications.status
-- is derived from the latest event (trigger in 0004). dedup_key makes every
-- writer idempotent: "gmail:<message id>", "csv:<row hash>", "manual:<uuid>".
create table application_events (
  id             bigint generated always as identity primary key,
  application_id bigint not null references applications(id),
  event_type     event_type not null,
  to_status      application_status,
  occurred_at    timestamptz not null,
  occurred_at_verification verification not null default 'verified',
  recorded_at    timestamptz not null default now(),
  verification   verification not null,
  source_kind    source_kind not null,
  source_ref     text,
  evidence       text,
  dedup_key      text not null unique,
  details        jsonb not null default '{}',
  constraint events_verified_has_source check (verification <> 'verified' or source_ref is not null)
);
create index application_events_app_idx on application_events (application_id, occurred_at desc);

-- -------------------------------------------------- recruiter interactions
create table recruiter_interactions (
  id               bigint generated always as identity primary key,
  contact_id       bigint references contacts(id),
  company_id       bigint references companies(id),
  application_id   bigint references applications(id),
  direction        text not null check (direction in ('inbound', 'outbound')),
  channel          text not null check (channel in ('email', 'linkedin', 'phone', 'video', 'in_person', 'other')),
  occurred_at      timestamptz not null,
  summary          text,
  role_discussed   text,
  gmail_message_id text unique,
  verification     verification not null default 'unknown',
  source_kind      source_kind not null,
  source_ref       text,
  created_at       timestamptz not null default now(),
  constraint ri_verified_has_source check (verification <> 'verified' or source_ref is not null)
);

-- ------------------------------------------------------------ interviews
create table interviews (
  id               bigint generated always as identity primary key,
  application_id   bigint not null references applications(id),
  round            smallint,
  interview_type   text check (interview_type in ('recruiter_screen', 'hiring_manager', 'portfolio_review',
                     'panel', 'technical', 'design_exercise', 'onsite', 'final', 'other', 'unknown')),
  scheduled_at     timestamptz,
  duration_min     smallint,
  interviewers     text,
  status           text not null default 'scheduled' check (status in ('requested', 'scheduled', 'completed', 'cancelled', 'rescheduled', 'no_show')),
  outcome          text check (outcome in ('advanced', 'rejected', 'pending', 'unknown')),
  notes            text,
  gmail_message_id text unique,
  verification     verification not null default 'unknown',
  source_kind      source_kind not null,
  source_ref       text,
  evidence         text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint interviews_verified_has_source check (verification <> 'verified' or source_ref is not null)
);

-- ------------------------------------------------------------ assessments
create table assessments (
  id               bigint generated always as identity primary key,
  application_id   bigint not null references applications(id),
  kind             text check (kind in ('design_exercise', 'take_home', 'whiteboard', 'questionnaire', 'online_assessment', 'other', 'unknown')),
  platform         text,
  sent_at          timestamptz,
  due_at           timestamptz,
  submitted_at     timestamptz,
  status           text not null default 'sent' check (status in ('sent', 'in_progress', 'submitted', 'passed', 'failed', 'expired', 'declined')),
  notes            text,
  gmail_message_id text unique,
  verification     verification not null default 'unknown',
  source_kind      source_kind not null,
  source_ref       text,
  evidence         text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint assessments_verified_has_source check (verification <> 'verified' or source_ref is not null)
);

-- ---------------------------------------------------------------- offers
create table offers (
  id               bigint generated always as identity primary key,
  application_id   bigint not null references applications(id),
  received_at      timestamptz,
  base_salary      integer,
  currency         text default 'USD',
  bonus            text,
  equity           text,
  start_date       date,
  decision_deadline date,
  status           text not null default 'pending' check (status in ('pending', 'negotiating', 'accepted', 'declined', 'rescinded', 'expired')),
  notes            text,
  gmail_message_id text unique,
  verification     verification not null default 'unknown',
  source_kind      source_kind not null,
  source_ref       text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint offers_verified_has_source check (verification <> 'verified' or source_ref is not null)
);

-- ------------------------------------------------------ follow-up actions
-- rule_key makes auto-generated follow-ups idempotent
-- ("no_reply_14d", "thank_you_after_interview:<interview id>").
create table follow_up_actions (
  id              bigint generated always as identity primary key,
  application_id  bigint references applications(id),
  contact_id      bigint references contacts(id),
  action_type     text not null check (action_type in ('status_check', 'thank_you_note', 'recruiter_reply',
                    'prepare_interview', 'submit_assessment', 'offer_decision', 'other')),
  due_on          date not null,
  status          text not null default 'open' check (status in ('open', 'done', 'skipped', 'cancelled')),
  completed_at    timestamptz,
  created_by      text not null check (created_by in ('rule', 'agent', 'user')),
  rule_key        text,
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index follow_up_rule_uq on follow_up_actions (application_id, rule_key) where rule_key is not null;

-- ------------------------------------------------------------ gmail sync
-- One row per mailbox. The cursor is the newest message date fully ingested;
-- incremental runs search from (cursor - overlap) so nothing at the edge is
-- missed, and idempotent upserts absorb the overlap.
create table gmail_sync_state (
  mailbox                 text primary key,
  cursor_internal_ms      bigint,               -- newest Gmail internalDate ingested (ms)
  cursor_message_id       text,
  last_run_id             bigint,
  last_success_at         timestamptz,
  backfill_completed_at   timestamptz,
  backfill_oldest_at      timestamptz,
  overlap_days            smallint not null default 2,
  queries                 jsonb not null default '[]',  -- the Gmail queries a run executes
  updated_at              timestamptz not null default now()
);

create table gmail_sync_runs (
  id                   bigint generated always as identity primary key,
  mailbox              text not null references gmail_sync_state(mailbox),
  mode                 text not null check (mode in ('backfill', 'incremental', 'replay')),
  started_at           timestamptz not null default now(),
  finished_at          timestamptz,
  window_after         date,
  window_before        date,
  status               text not null default 'running' check (status in ('running', 'succeeded', 'failed', 'partial')),
  messages_in          integer not null default 0,
  messages_new         integer not null default 0,
  applications_created integer not null default 0,
  applications_matched integer not null default 0,
  events_created       integer not null default 0,
  needs_review         integer not null default 0,
  errors               jsonb not null default '[]',
  notes                text
);

-- Provenance for everything Gmail-derived. Metadata and a short excerpt only;
-- full bodies stay in Gmail and are reachable through view_url.
create table gmail_messages (
  message_id        text primary key,
  thread_id         text not null,
  mailbox           text not null references gmail_sync_state(mailbox),
  internal_at       timestamptz not null,
  from_address      text,
  from_name         text,
  from_domain       text,
  subject           text,
  snippet           text check (length(snippet) <= 500),
  label_ids         text[] not null default '{}',
  view_url          text,
  classification    gmail_class not null default 'needs_review',
  classifier        text not null,              -- "rule:v1", "agent:extract-v1", "user"
  confidence        numeric(3,2),
  extracted         jsonb not null default '{}',  -- company, role, req id, evidence quotes, per-field verification
  company_id        bigint references companies(id),
  application_id    bigint references applications(id),
  first_run_id      bigint references gmail_sync_runs(id),
  last_run_id       bigint references gmail_sync_runs(id),
  ingest_count      integer not null default 1,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index gmail_messages_thread_idx on gmail_messages (thread_id);
create index gmail_messages_internal_idx on gmail_messages (internal_at desc);
create index gmail_messages_app_idx on gmail_messages (application_id);

-- updated_at triggers
do $$
declare t text;
begin
  foreach t in array array['companies','job_postings','resume_iterations','resume_versions','contacts',
                           'applications','interviews','assessments','offers','follow_up_actions',
                           'gmail_sync_state','gmail_messages']
  loop
    execute format('create trigger %I_touch before update on career.%I for each row execute function career.touch_updated_at()', t, t);
  end loop;
end $$;

-- append-only
create trigger application_events_no_update before update or delete on application_events
  for each row execute function career.forbid_mutation();
create trigger gmail_sync_runs_no_delete before delete on gmail_sync_runs
  for each row execute function career.forbid_mutation();
