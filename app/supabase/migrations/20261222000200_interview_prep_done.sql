-- Interview prep checklist on Overview: tick an item done or not done.
-- Same pattern as set_phone_lead_called: the web app connects as career_reader,
-- and this security-definer function can only flip the "done" flag of one prep
-- item on one interview. The site password (middleware.ts) gates the API route.

create or replace function career.set_interview_prep_done(p_id bigint, p_index int, p_done boolean)
returns table (done boolean)
language plpgsql security definer set search_path = career, pg_temp as $$
begin
  return query
  update career.interviews i
     set prep = jsonb_set(i.prep, array[p_index::text, 'done'], to_jsonb(p_done)),
         updated_at = now()
   where i.id = p_id
     and p_index >= 0 and p_index < jsonb_array_length(i.prep)
  returning (i.prep -> p_index ->> 'done')::boolean;
end $$;

revoke all on function career.set_interview_prep_done(bigint, int, boolean) from public, anon, authenticated;
grant execute on function career.set_interview_prep_done(bigint, int, boolean) to career_reader, career_app;
