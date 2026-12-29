-- 0022 Outreach drafts: messages written and logged before anything is sent.
-- A draft has status 'draft' and no sent_on; `cw.py outreach sent` turns it into a send.
alter table career.outreach alter column sent_on drop not null;
alter table career.outreach drop constraint if exists outreach_status_check;
alter table career.outreach add constraint outreach_status_check
  check (status in ('draft', 'sent', 'pending', 'replied', 'auto_reply', 'call_booked', 'no_reply', 'bounced'));
alter table career.outreach add constraint outreach_sent_unless_draft
  check (status = 'draft' or sent_on is not null);

-- Lead details for LinkedIn drafts.
alter table career.outreach
  add column if not exists posted_about_role boolean,      -- has this person posted about the role I applied for?
  add column if not exists role_post_url text,             -- the post, when there is one
  add column if not exists connection_degree text;         -- '1st', '2nd', '3rd' on LinkedIn

-- One draft per person per channel.
create unique index if not exists outreach_one_draft
  on career.outreach (channel, lower(contact)) where status = 'draft';
