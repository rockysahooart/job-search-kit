-- A resume often leaves out a school or course provider, or gives only a year. Keep what it says instead of failing.
set search_path = career, extensions;
alter table profile_education alter column institution drop not null;
alter table profile_certifications alter column issuer drop not null;
alter table profile_experience add column year_only text[] not null default '{}';   -- 'start' and 'end', when the month is unknown
alter table profile_education add column year_only text[] not null default '{}';
alter table profile_certifications add column year_only text[] not null default '{}';
