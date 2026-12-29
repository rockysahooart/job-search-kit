-- Anything recorded against a merged application goes to the one it was merged into.
-- Without this, an email matched to an old duplicate landed on a hidden record.
create or replace function career.surviving_application(p_id bigint) returns bigint
language sql stable set search_path = career, pg_temp as $$
  with recursive t as (
    select id, merged_into_id, 0 as hop from career.applications where id = p_id
    union all
    select a.id, a.merged_into_id, t.hop + 1
      from career.applications a join t on a.id = t.merged_into_id
     where t.hop < 10
  )
  select id from t order by hop desc limit 1;
$$;

create or replace function career.redirect_merged_application() returns trigger
language plpgsql set search_path = career, pg_temp as $$
begin
  if new.application_id is not null then
    new.application_id := coalesce(career.surviving_application(new.application_id), new.application_id);
  end if;
  return new;
end $$;

revoke all on function career.surviving_application(bigint) from public;
revoke all on function career.redirect_merged_application() from public;
grant execute on function career.surviving_application(bigint) to career_app;
grant execute on function career.redirect_merged_application() to career_app;

do $$
declare t text;
begin
  foreach t in array array['application_events','gmail_messages','interviews','recruiter_interactions',
                           'assessments','offers','follow_up_actions'] loop
    execute format('drop trigger if exists a_redirect_merged on career.%I', t);
    execute format('create trigger a_redirect_merged before insert on career.%I
                    for each row execute function career.redirect_merged_application()', t);
  end loop;
end $$;

-- Repair what already landed on merged duplicates.
update career.gmail_messages m set application_id = career.surviving_application(a.id)
  from career.applications a where a.id = m.application_id and a.merged_into_id is not null;

-- The surviving application has its own status check, so the duplicate's is dropped.
update career.follow_up_actions f set status = 'cancelled'
  from career.applications a
 where a.id = f.application_id and a.merged_into_id is not null and f.status = 'open';
