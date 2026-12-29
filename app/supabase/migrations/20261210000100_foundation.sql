-- 0001 foundation: private schema, least-privilege roles, enums, helpers.
--
-- Everything lives in the `career` schema. It is NOT in the Data API's exposed
-- schemas, anon/authenticated get no USAGE on it, and every table has RLS on
-- with policies only for the two workspace roles below. Three independent
-- layers, so a leaked anon key reads nothing.
--
-- Roles:
--   career_owner  owns the schema, runs migrations (not a superuser)
--   career_app    read/write for scripts. No DDL, no DELETE on history tables.
--   career_reader read-only, for ad-hoc natural-language queries.

-- Roles, the schema itself and pg_trgm are created by supabase/bootstrap.sql.tmpl
-- (run once as postgres). Migrations run as career_owner.

revoke all on schema career from public, anon, authenticated;
grant usage on schema career to career_app, career_reader;

-- --------------------------------------------------------------- settings
-- One row per setting, written by scripts/settings.py from config/settings.json.
create table career.app_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

-- The user's time zone, used wherever a timestamp is turned into a day.
create or replace function career.tz() returns text
language sql stable security definer set search_path = career, pg_temp as $$
  select coalesce((select value #>> '{}' from career.app_settings where key = 'timezone'), 'UTC')
$$;

-- 'target' when a job title matches the roles the user is looking for, else 'other'.
create or replace function career.role_family(p_title text) returns text
language sql stable security definer set search_path = career, pg_temp as $$
  select case when coalesce(p_title, '') ~* coalesce(
    (select nullif(value #>> '{}', '') from career.app_settings where key = 'target_pattern'), '.')
    then 'target' else 'other' end
$$;

-- ------------------------------------------------------------------ enums
-- How much we know about a record (or a single field of it).
--   verified  stated in a cited source (gmail message, tracker row, user)
--   inferred  derived by a rule or model; evidence recorded, may be wrong
--   unknown   not known; never guess
create type career.verification as enum ('verified', 'inferred', 'unknown');

create type career.source_kind as enum
  ('gmail', 'tracker_csv', 'manual', 'figma', 'job_board', 'resume_system', 'system');

create type career.application_status as enum
  ('researching', 'started', 'applied', 'recruiter_screen', 'assessment',
   'interviewing', 'offer', 'accepted', 'rejected', 'withdrawn', 'no_response');

create type career.event_type as enum
  ('recorded', 'started', 'applied', 'acknowledged', 'status_update',
   'recruiter_screen', 'interview_scheduled', 'interview_completed',
   'assessment_sent', 'assessment_submitted', 'offer', 'offer_accepted',
   'offer_declined', 'rejected', 'withdrawn', 'follow_up_sent', 'note');

create type career.gmail_class as enum
  ('application_confirmation', 'rejection', 'interview_invite', 'recruiter_screen',
   'assessment', 'offer', 'status_update', 'incomplete_application',
   'recruiter_outreach', 'withdrawal', 'job_alert', 'unrelated', 'needs_review');

create type career.resume_status as enum
  ('draft_awaiting_approval', 'approved', 'rejected', 'retired');

-- ---------------------------------------------------------------- helpers
-- Company names: lower case, "&" -> "and", drop punctuation and legal suffixes.
create or replace function career.norm_company(p text) returns text
language sql immutable parallel safe as $$
  select nullif(btrim(regexp_replace(regexp_replace(regexp_replace(
           lower(replace(coalesce(p, ''), '&', ' and ')),
           '[^a-z0-9 ]+', ' ', 'g'),
           '\m(the|inc|incorporated|llc|ltd|limited|corp|corporation|co|company|plc|lp|llp|gmbh|sa|ag|holdings|group)\M', ' ', 'g'),
           '\s+', ' ', 'g')), '')
$$;

-- Role titles: lower case, expand common abbreviations, drop requisition ids
-- (R10442, JR-1234, REQ123) and punctuation. "Sr. UX Designer (Remote)" and
-- "Senior UX Designer - Remote" normalize to the same key.
create or replace function career.norm_role(p text) returns text
language sql immutable parallel safe as $$
  select nullif(btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
           lower(replace(coalesce(p, ''), '&', ' and ')),
           '\m(r|jr|req|job|id)[- ]?[0-9]{3,}\M', ' ', 'g'),
           '\((remote|hybrid|onsite|on-site|contract|full[- ]time|part[- ]time)\)', ' ', 'g'),
           '[^a-z0-9 ]+', ' ', 'g'),
           '\m(sr)\M', 'senior', 'g'),
           '\s+', ' ', 'g')), '')
$$;

create or replace function career.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Append-only guard for history tables.
create or replace function career.forbid_mutation() returns trigger
language plpgsql as $$
begin
  raise exception '% is append-only: % is not allowed', tg_table_name, tg_op
    using errcode = 'insufficient_privilege';
end $$;
