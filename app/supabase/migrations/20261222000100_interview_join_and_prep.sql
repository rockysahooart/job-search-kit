-- Interview call details and preparation, shown at the top of Overview.
alter table career.interviews
  add column if not exists join_url text,
  add column if not exists join_details text,
  add column if not exists prep jsonb not null default '[]'::jsonb;

comment on column career.interviews.join_url is 'Link to join the call (Teams, Zoom, Meet).';
comment on column career.interviews.join_details is 'Meeting ID, passcode and phone dial-in, one line.';
comment on column career.interviews.prep is 'Ordered prep items: [{"text": "...", "href": "optional link"}].';
