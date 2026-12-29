-- 0024 Feedback from employers, grouped into themes, each paired with the change it drives.
-- kind 'critique' = something to fix; 'strength' = something an employer singled out as good.
create table if not exists career.feedback_items (
  id               bigserial primary key,
  application_id   bigint references career.applications(id),
  gmail_message_id text,
  received_on      date not null,
  kind             text not null default 'critique' check (kind in ('critique', 'strength')),
  theme            text not null,      -- e.g. 'Distinct visual character'
  phrase           text not null,      -- a short quote, at most a few words
  change_text      text,               -- the portfolio or application change it drives
  change_status    text not null default 'planned' check (change_status in ('planned', 'in_progress', 'addressed')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (gmail_message_id, theme)
);
alter table career.feedback_items enable row level security;
create policy feedback_items_reader on career.feedback_items for select to career_reader using (true);
create policy feedback_items_app on career.feedback_items for all to career_app using (true) with check (true);
grant select on career.feedback_items to career_reader;
grant select, insert, update on career.feedback_items to career_app;
grant usage on sequence career.feedback_items_id_seq to career_app;
