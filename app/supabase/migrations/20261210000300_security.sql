-- 0003 security: RLS on every table, policies only for the workspace roles,
-- explicit grants, nothing for anon/authenticated/public.

set search_path = career, extensions;

-- Revoke anything Supabase defaults might have granted.
revoke all on all tables in schema career from public, anon, authenticated;
revoke all on all sequences in schema career from public, anon, authenticated;
revoke all on all functions in schema career from public, anon, authenticated;
alter default privileges in schema career revoke all on tables from public, anon, authenticated;
alter default privileges in schema career revoke all on sequences from public, anon, authenticated;
alter default privileges in schema career revoke execute on functions from public, anon, authenticated;

-- RLS everywhere. The owner (career_owner, the migration role) is exempt as
-- table owner; every other role, including anon and authenticated, is not.
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'career' loop
    execute format('alter table career.%I enable row level security', t.tablename);
    -- reader: read everything
    execute format('create policy reader_select on career.%I for select to career_reader using (true)', t.tablename);
    execute format('grant select on career.%I to career_reader', t.tablename);
  end loop;
end $$;

-- app: read + insert + update on mutable tables (no DELETE except follow-ups,
-- which can be cancelled instead, and aliases, which can be corrected).
do $$
declare t text;
begin
  foreach t in array array['companies','application_sources','job_postings','resume_iterations','resume_versions',
                           'contacts','applications','recruiter_interactions','interviews','assessments','offers',
                           'follow_up_actions','app_settings','gmail_sync_state','gmail_messages','gmail_sync_runs','company_aliases']
  loop
    execute format('grant select, insert, update on career.%I to career_app', t);
    execute format('create policy app_select on career.%I for select to career_app using (true)', t);
    execute format('create policy app_insert on career.%I for insert to career_app with check (true)', t);
    execute format('create policy app_update on career.%I for update to career_app using (true) with check (true)', t);
  end loop;
end $$;

grant delete on career.company_aliases to career_app;
create policy app_delete on career.company_aliases for delete to career_app using (true);

-- history: insert + select only. The trigger also blocks UPDATE/DELETE for the owner.
grant select, insert on career.application_events to career_app;
create policy app_select on career.application_events for select to career_app using (true);
create policy app_insert on career.application_events for insert to career_app with check (true);

-- Runs can be closed (update) but never deleted: covered above (no DELETE grant).

grant usage, select on all sequences in schema career to career_app;
grant execute on all functions in schema career to career_app;
grant execute on function career.norm_company(text), career.norm_role(text), career.tz(), career.role_family(text) to career_reader;
