-- 0018 Rejection reviews: one row per rejected application, from reading the
-- rejection email (wording) and comparing the posting with what was sent.
-- Loaded by scripts/load_rejection_reviews.py; read by the analytics page.
create table if not exists career.rejection_reviews (
  application_id     bigint primary key references career.applications(id),
  message_id         text,
  received_at        timestamptz,
  wording_category   text not null,
  mentions           text[] not null default '{}',
  keeps_on_file      boolean,
  human_signed       boolean,
  sender_kind        text,
  quote              text,
  posting_found      boolean,
  years_required     int,
  years_claimed      text,
  hours_to_reject    numeric,
  primary_factor     text,
  secondary_factors  text[] not null default '{}',
  evidence           text,
  reframe            text,
  reviewed_at        timestamptz not null default now()
);

alter table career.rejection_reviews enable row level security;
revoke all on career.rejection_reviews from public, anon, authenticated;
create policy reader_select on career.rejection_reviews for select to career_reader using (true);
grant select on career.rejection_reviews to career_reader;
grant select, insert, update on career.rejection_reviews to career_app;
create policy app_select on career.rejection_reviews for select to career_app using (true);
create policy app_insert on career.rejection_reviews for insert to career_app with check (true);
create policy app_update on career.rejection_reviews for update to career_app using (true) with check (true);
