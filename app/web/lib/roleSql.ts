// SQL shared by Overview, Insights and Analytics.

export type Level = { grp: string; n: number; rejected: number; positive: number };

// Results by level for the roles the user wants, and everything else as one group, for
// applications old enough to have an answer. career.role_family reads the wanted titles
// from settings.
export const LEVEL_SQL = `with a as (
  select v.role, v.effective_status as st, career.role_family(v.role) as fam
    from career.v_applications v
    join career.applications x on x.id = v.application_id
   where x.merged_into_id is null
     and v.applied_at is not null
     and v.applied_at <= now() - interval '4 days'
     and v.effective_status not in ('researching', 'started')
), t as (
  select st, fam,
         case when role ~* '(\\msenior\\M|\\msr\\M|\\mlead\\M|\\mstaff\\M|\\mprincipal\\M|\\miii\\M)' then 'senior'
              when role ~* '(\\mjunior\\M|\\mjr\\M|\\massociate\\M|\\mentry\\M|new grad)' then 'junior'
              else 'mid' end as lvl
    from a
)
select case when fam = 'target' then lvl || ' target' else 'other' end as grp,
       count(*)::int as n,
       count(*) filter (where st = 'rejected')::int as rejected,
       count(*) filter (where st in ('assessment', 'recruiter_screen', 'interviewing', 'offer'))::int as positive
  from t group by 1 order by 1
`;
export const LEVEL_LABEL: Record<string, string> = {
  "senior target": "Your roles, senior",
  "mid target": "Your roles, mid-level",
  "junior target": "Your roles, junior",
  other: "Other roles",
};

export const OPEN_ROLES = `
  select f.id::text as id, f.company, f.title, f.seniority, f.url, f.posted_at::text as posted_at
    from career.v_job_feed f
   where f.posting_status = 'open'
     and not coalesce(f.already_applied, false)
     and not coalesce(f.applied_to_company, false)
     and not exists (select 1 from career.v_applications v
                      where (v.applied_at is not null or v.effective_status = 'rejected')
                        and v.company ~* ('\\m' || regexp_replace(f.company, '[^[:alnum:] ]', '.', 'g') || '\\M'))
   order by f.priority nulls last, f.fit_score desc nulls last, f.posted_at desc nulls last`;
