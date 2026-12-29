-- The Leads page's "Called" checkbox: the dashboard's first (and only) write.
-- The web app still connects only as
-- career_reader. Instead of giving that role write grants, this one
-- security-definer function can flip a phone lead between not_called and
-- called, and nothing else. It never touches applications, events or any
-- other table. The site password (middleware.ts) gates the API route that calls it.

create or replace function career.set_phone_lead_called(p_id bigint, p_called boolean)
returns table (call_status text, called_on date)
language plpgsql security definer set search_path = career, pg_temp as $$
begin
  return query
  update career.phone_leads p
     set call_status = case
                         when p_called and p.call_status = 'not_called' then 'called'
                         when p_called then p.call_status          -- keep a richer outcome (transferred, voicemail...)
                         else 'not_called'
                       end,
         called_on = case when p_called then coalesce(p.called_on, (now() at time zone career.tz())::date) else null end,
         updated_at = now()
   where p.id = p_id
  returning p.call_status, p.called_on;
end $$;

revoke all on function career.set_phone_lead_called(bigint, boolean) from public, anon, authenticated;
grant execute on function career.set_phone_lead_called(bigint, boolean) to career_reader, career_app;
