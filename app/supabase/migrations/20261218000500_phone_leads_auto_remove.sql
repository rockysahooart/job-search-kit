-- Phone leads leave the Leads page when the company rejects the user.
-- When the Gmail sync (or a manual `cw.py event`) records a rejection, the
-- trigger below marks every phone lead for that company removed, so the
-- dashboard stops listing it. Rows are kept, not deleted, with the reason and
-- the event that removed them.
--   no_reply leads: removed by any rejection on or after the applied date.
--   auto_rejected leads were listed knowing an automated rejection had
--   arrived, so only a rejection recorded after the lead was added removes them.
-- A rerun of scripts/load_phone_leads.py never clears removed_at.

alter table career.phone_leads
  add column if not exists removed_at timestamptz,
  add column if not exists removed_reason text,
  add column if not exists removed_by_event bigint references career.application_events(id);

create or replace function career.phone_leads_remove_rejected() returns trigger
language plpgsql security definer set search_path = career, pg_temp as $$
begin
  if new.to_status is distinct from 'rejected' then
    return null;
  end if;
  update career.phone_leads p
     set removed_at = now(),
         removed_reason = 'Rejected ' || to_char(new.occurred_at at time zone career.tz(), 'Mon DD')
                          || coalesce(' (' || ra.role_title || ')', ''),
         removed_by_event = new.id,
         updated_at = now()
    from career.applications ra, career.applications la
   where ra.id = new.application_id
     and la.id = p.application_id
     and la.company_id = ra.company_id
     and p.removed_at is null
     and ((p.reply_status = 'no_reply' and new.occurred_at::date >= coalesce(p.applied_on, '-infinity'::date))
          or (p.reply_status = 'auto_rejected' and new.recorded_at > p.created_at));
  return null;
end $$;

drop trigger if exists phone_leads_remove_rejected on career.application_events;
create trigger phone_leads_remove_rejected after insert on career.application_events
  for each row execute function career.phone_leads_remove_rejected();

-- Backfill: rejections synced between loading the leads and this migration.
update career.phone_leads p
   set removed_at = now(),
       removed_reason = 'Rejected ' || to_char(e.occurred_at at time zone career.tz(), 'Mon DD')
                        || coalesce(' (' || ra.role_title || ')', ''),
       removed_by_event = e.id,
       updated_at = now()
  from career.application_events e
  join career.applications ra on ra.id = e.application_id
  join career.applications la on la.company_id = ra.company_id
 where la.id = p.application_id
   and e.to_status = 'rejected'
   and p.removed_at is null
   and ((p.reply_status = 'no_reply' and e.occurred_at::date >= coalesce(p.applied_on, '-infinity'::date))
        or (p.reply_status = 'auto_rejected' and e.recorded_at > p.created_at));
