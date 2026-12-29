-- Job discovery runs also count postings that were refreshed (seen again and updated),
-- so each scheduled run records added / updated / closed.
set search_path = career, extensions;

alter table job_discovery_runs
  add column if not exists jobs_updated integer not null default 0;
