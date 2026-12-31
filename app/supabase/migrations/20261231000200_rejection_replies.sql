-- 0036 Rejections that can be answered. The Gmail sync stores who a rejection came from; this works
-- out whether a reply would reach anyone, so the agent can draft a short question about the reason.
-- Drafts live in career.outreach like any other message, with found_via 'rejection email'.

alter table career.gmail_messages
  add column if not exists reply_to text,                               -- the Reply-To address, when it differs from the sender
  add column if not exists replies_refused boolean not null default false, -- the email itself says replies are not read
  add column if not exists reply_skipped text;                          -- why the user chose not to answer

-- A draft can be thrown away without being sent.
alter table career.outreach drop constraint if exists outreach_status_check;
alter table career.outreach add constraint outreach_status_check
  check (status in ('draft', 'discarded', 'sent', 'pending', 'replied', 'auto_reply', 'call_booked', 'no_reply', 'bounced'));
alter table career.outreach drop constraint if exists outreach_sent_unless_draft;
alter table career.outreach add constraint outreach_sent_unless_draft
  check (status in ('draft', 'discarded') or sent_on is not null);

-- What a reply should make better, so answers can be counted by area.
alter table career.feedback_items add column if not exists area text
  check (area in ('portfolio', 'resume', 'skills', 'experience', 'interview', 'other'));

-- 'none': nobody reads it. 'shared': a team inbox such as careers@. 'direct': any other address.
create or replace function career.reply_kind(address text) returns text
language sql immutable set search_path = career, pg_temp as $$
  select case
    when address is null or address !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then 'none'
    when split_part(lower(address), '@', 1) ~
         '(no[-_.]?reply|not?[-_.]?respond|do[-_.]?not|donotreply|notification|mailer|bounce|postmaster|automat|unattended|unmonitored|^alerts?$|^system$)' then 'none'
    -- hiring systems send from their own addresses; a reply there only works when the email gives a Reply-To
    when split_part(lower(address), '@', 2) ~
         '(^|\.)(myworkday\.com|myworkdayjobs\.com|greenhouse\.io|greenhouse-mail\.io|lever\.co|ashbyhq\.com|icims\.com|smartrecruiters\.com|successfactors\.(com|eu)|taleo\.net|oraclecloud\.com|jobvite\.com|workablemail\.com|bamboohr\.com|applytojob\.com|ultipro\.com|paylocity\.com|dayforcehcm\.com|breezy\.hr|rippling\.com|jazzhr\.com|recruitee\.com|teamtailor\.com|eightfold\.ai|avature\.net|phenompeople\.com|governmentjobs\.com|linkedin\.com|indeed\.com|indeedemail\.com)$' then 'none'
    when split_part(lower(address), '@', 1) ~
         '^(careers?|jobs?|recruit(ing|ment|er|ers)?|talent([-_.]?(acquisition|team))?|hr|human[-_.]?resources|hiring|people([-_.]?(ops|team))?|staffing|info|hello|contact|team|apply|applications?|candidates?|support|admin|office)([-_.+].*)?$' then 'shared'
    else 'direct' end
$$;

-- One row for each application whose latest status is rejected, with the address a reply would go to.
create or replace view career.v_rejection_replies with (security_invoker = true) as
with latest as (
  select distinct on (g.application_id) g.*
    from career.gmail_messages g
   where g.classification = 'rejection' and g.application_id is not null
   order by g.application_id, g.internal_at desc
), addressed as (
  select l.*,
         case when l.replies_refused then 'none'
              when career.reply_kind(l.reply_to) <> 'none' then career.reply_kind(l.reply_to)
              when l.reply_to is not null then 'none'
              else career.reply_kind(l.from_address) end as address_kind
    from latest l
)
select a.id as application_id, c.name as company, a.role_title as role, m.message_id, m.thread_id, m.internal_at as received_at,
       m.from_name, m.subject, m.snippet, m.view_url, m.address_kind,
       case when m.address_kind = 'none' then null else lower(coalesce(m.reply_to, m.from_address)) end as reply_address,
       o.id as outreach_id, o.message_text, o.sent_on, o.replied_on, m.reply_skipped,
       case when o.status = 'draft' then 'drafted'
            when o.status in ('replied', 'call_booked') then 'answered'
            when o.id is not null then 'asked'
            when m.reply_skipped is not null then 'skipped'
            when m.address_kind = 'none' then 'cannot_reply'
            when exists (select 1 from career.outreach x
                          where x.channel = 'email' and x.found_via = 'rejection email'
                            and lower(x.contact) = lower(coalesce(m.reply_to, m.from_address))
                            and (x.status = 'draft' or x.sent_on > now()::date - 90)) then 'asked_recently'
            else 'can_ask' end as state
  from addressed m
  join career.applications a on a.id = m.application_id
  join career.companies c on c.id = a.company_id
  left join lateral (select * from career.outreach x
                      where x.application_id = a.id and x.channel = 'email' and x.found_via = 'rejection email' and x.status <> 'discarded'
                      order by x.id desc limit 1) o on true
 where a.merged_into_id is null and (a.status = 'rejected' or o.id is not null);

grant select on career.v_rejection_replies to career_reader, career_app;
grant execute on function career.reply_kind(text) to career_reader, career_app;
