-- 0006 seed: where applications can come from.

set search_path = career, extensions;

insert into application_sources (code, name, kind) values
  ('company_site', 'Company careers site', 'company_site'),
  ('workday', 'Workday portal', 'ats'),
  ('greenhouse', 'Greenhouse job board', 'ats'),
  ('lever', 'Lever job board', 'ats'),
  ('ashby', 'Ashby job board', 'ats'),
  ('icims', 'iCIMS portal', 'ats'),
  ('smartrecruiters', 'SmartRecruiters', 'ats'),
  ('successfactors', 'SAP SuccessFactors', 'ats'),
  ('oracle', 'Oracle Recruiting', 'ats'),
  ('governmentjobs', 'GovernmentJobs (NEOGOV)', 'ats'),
  ('linkedin_easy_apply', 'LinkedIn Easy Apply', 'job_board'),
  ('linkedin', 'LinkedIn job post (external apply)', 'job_board'),
  ('indeed', 'Indeed', 'job_board'),
  ('wellfound', 'Wellfound', 'job_board'),
  ('dice', 'Dice', 'job_board'),
  ('builtin', 'Built In', 'job_board'),
  ('referral', 'Referral', 'referral'),
  ('recruiter_outreach', 'Recruiter reached out', 'recruiter'),
  ('agency', 'Staffing agency', 'recruiter'),
  ('network', 'Personal network', 'network'),
  ('unknown', 'Unknown', 'other')
on conflict (code) do nothing;
