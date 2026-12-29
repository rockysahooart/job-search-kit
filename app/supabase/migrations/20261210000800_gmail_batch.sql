-- 0008 batch ingest: process messages oldest-first, each in its own
-- subtransaction, record per-message errors on the run instead of aborting.

set search_path = career, extensions;

create or replace function career.ingest_gmail_batch(p jsonb, p_run bigint, p_mailbox text)
returns jsonb
language plpgsql as $$
declare
  m jsonb;
  r jsonb;
  c_in int := 0; c_new int := 0; c_created int := 0; c_matched int := 0; c_events int := 0; c_review int := 0;
  errs jsonb := '[]';
begin
  for m in select value from jsonb_array_elements(p) order by (value->>'internal_ms')::bigint, value->>'message_id' loop
    c_in := c_in + 1;
    begin
      r := career.ingest_gmail_message(m, p_run, p_mailbox);
      if r->>'message' = 'new' then c_new := c_new + 1; end if;
      if r->>'application' = 'created' then c_created := c_created + 1; end if;
      if r->>'application' = 'matched' then c_matched := c_matched + 1; end if;
      if r->>'event' = 'created' then c_events := c_events + 1; end if;
      if r->>'result' = 'needs_review' then c_review := c_review + 1; end if;
    exception when others then
      errs := errs || jsonb_build_object('message_id', m->>'message_id', 'error', sqlerrm);
    end;
  end loop;

  update career.gmail_sync_runs set
    messages_in = messages_in + c_in,
    messages_new = messages_new + c_new,
    applications_created = applications_created + c_created,
    applications_matched = applications_matched + c_matched,
    events_created = events_created + c_events,
    needs_review = needs_review + c_review,
    errors = errors || errs
  where id = p_run;

  return jsonb_build_object('in', c_in, 'new', c_new, 'apps_created', c_created, 'apps_matched', c_matched,
                            'events_created', c_events, 'needs_review', c_review, 'errors', errs);
end $$;

grant execute on function career.ingest_gmail_batch(jsonb, bigint, text) to career_app;
