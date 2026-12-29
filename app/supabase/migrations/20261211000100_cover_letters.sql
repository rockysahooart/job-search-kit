-- 0013 cover letters: the exact text sent with each application, stored on the application.
set search_path = career, extensions;

alter table applications
  add column if not exists cover_letter      text,
  add column if not exists cover_letter_kind text check (cover_letter_kind in ('letter', 'written_answers')),
  add column if not exists cover_letter_at   timestamptz;

comment on column applications.cover_letter is
  'Verbatim text submitted: a cover letter, or the written answers when the form had no letter field (see cover_letter_kind).';
