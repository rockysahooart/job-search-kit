import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";

export type Headline = { jobs: number; sent: number; in_feed: number; today: number; sent_10d: number };

// Every distinct job the dashboard tracks: all applications (any status, merged duplicates excluded)
// plus feed postings that don't already match an application (same posting, or same company and title).
export function getHeadline() {
  const sql = reader();
  return safe(
    "headline totals",
    sql<Headline[]>`
      with apps as (
        select a.id, a.company_id, a.role_title, a.job_posting_id, a.created_at
          from career.applications a
         where a.merged_into_id is null
      ),
      feed as (
        select p.id, p.discovered_at
          from career.job_postings p
         where not p.dismissed
           and not exists (
             select 1 from apps a
              where a.job_posting_id = p.id
                 or (a.company_id = p.company_id and lower(btrim(a.role_title)) = lower(btrim(p.title))))
      ),
      day as (select (date_trunc('day', now() at time zone career.tz()) at time zone career.tz()) as start)
      select ((select count(*) from apps) + (select count(*) from feed))::int as jobs,
             (select count(*) from career.v_applications v join apps a on a.id = v.application_id
               where v.effective_status not in ('researching', 'started'))::int as sent,
             (select count(*) from feed)::int as in_feed,
             ((select count(*) from apps, day where apps.created_at >= day.start)
              + (select count(*) from feed, day where feed.discovered_at >= day.start))::int as today,
             (select count(*) from career.v_applications v join apps a on a.id = v.application_id
               where v.applied_at >= now() - interval '10 days'
                 and v.effective_status not in ('researching', 'started'))::int as sent_10d`,
  );
}

export function headlineHint(h: Headline | undefined) {
  if (!h) return undefined;
  return `${h.sent.toLocaleString("en-US")} applications sent · ${h.in_feed.toLocaleString("en-US")} in the feed · ${h.today.toLocaleString("en-US")} added today`;
}
