import Link from "next/link";
import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { fmtDateTime, humanize } from "@/lib/format";
import { DbError, Empty, ExternalLink, PageHeader, Section } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Easy Apply", robots: { index: false, follow: false } };

// LinkedIn listings that only offer Easy Apply. The agent never applies through
// Easy Apply, so they are logged here to review or to find on the company site.

type Job = {
  id: string;
  linkedin_job_id: string;
  company: string;
  role_title: string;
  location: string | null;
  work_arrangement: string | null;
  pay: string | null;
  posted: string | null;
  applicants: string | null;
  role_family: string | null;
  company_site_url: string | null;
  status: string;
  notes: string | null;
  found_at: Date;
  already_applied: boolean;
  applied_roles: string | null;
};

const STATUSES = {
  logged: "Logged",
  found_on_company_site: "On company site",
  applied_on_company_site: "Applied on company site",
  not_a_fit: "Not a fit",
} as const;
const STATUS_TONE: Record<string, string> = {
  logged: "neutral",
  found_on_company_site: "info",
  applied_on_company_site: "good",
  not_a_fit: "muted",
};
type Status = keyof typeof STATUSES;

function pick<T extends string>(options: Record<T, string>, v: string | undefined): T | "" {
  return v && Object.prototype.hasOwnProperty.call(options, v) ? (v as T) : "";
}

export default async function EasyApplyPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const sp = await searchParams;
  const status = pick<Status>(STATUSES, sp.status);
  const sql = reader();

  // The filter value is a whitelisted key passed as a bound parameter.
  const result = await safe(
    "Easy Apply jobs",
    sql<Job[]>`
      select id::text, linkedin_job_id, company, role_title, location, work_arrangement, pay, posted, applicants,
             role_family, company_site_url, status, notes, found_at, already_applied, applied_roles
        from career.v_easy_apply_jobs
       where (${status || null}::text is null or status = ${status || null}::text)
       order by found_at desc, id desc`,
  );

  return (
    <>
      <PageHeader title="Easy Apply" />
      <p className="muted">LinkedIn jobs that only offer Easy Apply. Apply on the company site when the role is there.</p>

      <form className="filters" method="get" aria-label="Filter Easy Apply jobs">
        <select name="status" defaultValue={status} aria-label="Status">
          <option value="">Any status</option>
          {(Object.keys(STATUSES) as Status[]).map((k) => (
            <option key={k} value={k}>
              {STATUSES[k]}
            </option>
          ))}
        </select>
        <button className="btn" type="submit">
          Apply
        </button>
        {status && (
          <Link href="/easy-apply" className="small">
            Clear
          </Link>
        )}
      </form>

      <Section title="Jobs" aside={result.ok ? `${result.data.length} shown, newest first` : undefined}>
        {!result.ok ? (
          <DbError what="Easy Apply jobs" />
        ) : result.data.length === 0 ? (
          <Empty>{status ? "No jobs match this status." : "No Easy Apply jobs yet. Your agent adds them from LinkedIn searches."}</Empty>
        ) : (
          <div className="table-wrap stack">
            <table className="fit-table">
              <colgroup>
                <col style={{ width: "34%" }} />
                <col style={{ width: "22%" }} />
                <col />
                <col style={{ width: "170px" }} />
              </colgroup>
              <thead>
                <tr>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Links</th>
                  <th>Already applied</th>
                </tr>
              </thead>
              <tbody>
                {result.data.map((j) => (
                  <tr key={j.id}>
                    <td data-label="Role">
                      <strong>{j.company}</strong>
                      <div>{j.role_title}</div>
                      <div className="muted small">
                        {[j.location,
                          j.work_arrangement && j.work_arrangement !== "unknown" ? humanize(j.work_arrangement) : null,
                          j.pay]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                      <div className="muted small">
                        {[j.posted ? `Posted ${j.posted}` : null, j.applicants, `Logged ${fmtDateTime(j.found_at)}`]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </td>
                    <td data-label="Status">
                      <span className={`badge badge-${STATUS_TONE[j.status] ?? "neutral"}`}>
                        {STATUSES[j.status as Status] ?? humanize(j.status)}
                      </span>
                      {j.role_family && <div className="small muted">{humanize(j.role_family)}</div>}
                      {j.notes && <div className="small">{j.notes}</div>}
                    </td>
                    <td data-label="Links">
                      <div>
                        <ExternalLink href={`https://www.linkedin.com/jobs/view/${encodeURIComponent(j.linkedin_job_id)}/`}>
                          View on LinkedIn
                        </ExternalLink>
                      </div>
                      {j.company_site_url && (
                        <div>
                          <ExternalLink href={j.company_site_url}>Company site</ExternalLink>
                        </div>
                      )}
                    </td>
                    <td data-label="Already applied">
                      {j.already_applied ? (
                        <>
                          <span className="badge badge-info">Yes</span>
                          <div className="small muted">{j.applied_roles}</div>
                        </>
                      ) : (
                        <span>No</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </>
  );
}
