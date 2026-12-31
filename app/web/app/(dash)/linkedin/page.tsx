import Link from "next/link";
import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { fmtCalendarDate, fmtDateTime, humanize } from "@/lib/format";
import { DbError, Empty, ExternalLink, PageHeader, Section } from "@/components/ui";
import { DraftsToSend, MessagesSent } from "./outreach";

export const dynamic = "force-dynamic";
export const metadata = { title: "LinkedIn Leads", robots: { index: false, follow: false } };

// Behind its own password (middleware.ts): rows name hiring managers and
// their public contact details.

type Lead = {
  id: string;
  post_url: string;
  post_date: Date;
  poster_name: string;
  poster_title: string | null;
  company: string;
  role_title: string;
  seniority: string | null;
  years_required: string | null;
  location: string | null;
  work_arrangement: string | null;
  how_to_apply: string;
  apply_methods: string[];
  apply_url: string | null;
  apply_url_status: string;
  apply_checked_at: Date | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_notes: string | null;
  fit: string;
  fit_notes: string | null;
  already_applied: boolean;
  applied_same_role: boolean | null;
  applied_roles: string | null;
};

const FITS = { strong: "Strong", good: "Good", stretch: "Stretch", not_a_fit: "Not a fit" } as const;
const METHODS = { link: "Apply link", dm: "DM", email: "Email", comment: "Comment", connect: "Connect" } as const;
const APPLIED = { no: "Not applied yet", yes: "Already applied" } as const;
const FIT_TONE: Record<string, string> = { strong: "good", good: "info", stretch: "warn", not_a_fit: "muted" };

type Fit = keyof typeof FITS;
type Method = keyof typeof METHODS;
type Applied = keyof typeof APPLIED;

function pick<T extends string>(options: Record<T, string>, v: string | undefined): T | "" {
  return v && Object.prototype.hasOwnProperty.call(options, v) ? (v as T) : "";
}

const EMAIL = /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i;

export default async function LinkedInLeadsPage({
  searchParams,
}: {
  searchParams: Promise<{ fit?: string; method?: string; applied?: string }>;
}) {
  const sp = await searchParams;
  const fit = pick<Fit>(FITS, sp.fit);
  const method = pick<Method>(METHODS, sp.method);
  const applied = pick<Applied>(APPLIED, sp.applied);
  const sql = reader();

  // Filter values are whitelisted keys passed as bound parameters.
  const result = await safe(
    "LinkedIn leads",
    sql<Lead[]>`
      select id::text, post_url, post_date, poster_name, poster_title, company, role_title, seniority,
             years_required, location, work_arrangement, how_to_apply, apply_methods, apply_url,
             apply_url_status, apply_checked_at, contact_name, contact_email, contact_notes, fit, fit_notes,
             already_applied, applied_same_role, applied_roles
        from career.v_linkedin_leads
       where (${fit || null}::text is null or fit = ${fit || null}::text)
         and (${method || null}::text is null or ${method || null}::text = any(apply_methods))
         and (${applied || null}::text is null or already_applied = (${applied || null}::text = 'yes'))
       order by post_date desc, id desc`,
  );
  const totals = await safe(
    "LinkedIn lead totals",
    sql<{ n: number; with_link: number; dm_or_email_only: number; strong: number }[]>`
      select count(*)::int as n,
             count(*) filter (where apply_url is not null)::int as with_link,
             count(*) filter (where apply_url is null)::int as dm_or_email_only,
             count(*) filter (where fit = 'strong')::int as strong
        from career.linkedin_leads`,
  );
  const filtered = Boolean(fit || method || applied);
  const t = totals.ok ? totals.data[0] : null;

  return (
    <>
      <PageHeader title="LinkedIn Leads" />
      {t && (
        <p className="muted">
          {t.n} leads · {t.with_link} with an apply link · {t.strong} strong. Apply on the company site.
        </p>
      )}

      <form className="filters" method="get" aria-label="Filter leads">
        <select name="fit" defaultValue={fit} aria-label="Fit">
          <option value="">Any fit</option>
          {(Object.keys(FITS) as Fit[]).map((k) => (
            <option key={k} value={k}>
              {FITS[k]}
            </option>
          ))}
        </select>
        <select name="method" defaultValue={method} aria-label="How to apply">
          <option value="">Any apply method</option>
          {(Object.keys(METHODS) as Method[]).map((k) => (
            <option key={k} value={k}>
              {METHODS[k]}
            </option>
          ))}
        </select>
        <select name="applied" defaultValue={applied} aria-label="Already applied">
          <option value="">Applied or not</option>
          {(Object.keys(APPLIED) as Applied[]).map((k) => (
            <option key={k} value={k}>
              {APPLIED[k]}
            </option>
          ))}
        </select>
        <button className="btn" type="submit">
          Apply
        </button>
        {filtered && (
          <Link href="/linkedin" className="small">
            Clear
          </Link>
        )}
      </form>

      <Section title="Leads" aside={result.ok ? `${result.data.length} shown, newest first` : undefined}>
        {!result.ok ? (
          <DbError what="LinkedIn leads" />
        ) : result.data.length === 0 ? (
          <Empty>{filtered ? "No leads match these filters." : "No leads yet. Your agent adds them from LinkedIn post searches."}</Empty>
        ) : (
          <div className="table-wrap stack">
            <table className="fit-table">
              <colgroup>
                <col style={{ width: "19%" }} />
                <col style={{ width: "15%" }} />
                <col style={{ width: "17%" }} />
                <col style={{ width: "19%" }} />
                <col style={{ width: "15%" }} />
                <col style={{ width: "15%" }} />
              </colgroup>
              <thead>
                <tr>
                  <th>Role</th>
                  <th>Poster</th>
                  <th>Fit</th>
                  <th>How to apply</th>
                  <th>Links</th>
                  <th>Already applied</th>
                </tr>
              </thead>
              <tbody>
                {result.data.map((l) => (
                  <tr key={l.id}>
                    <td data-label="Role">
                      <strong>{l.company}</strong>
                      <div>{l.role_title}</div>
                      <div className="muted small">Posted {fmtCalendarDate(l.post_date)}</div>
                      <div className="muted small">
                        {[l.years_required && l.years_required !== "not stated" ? l.years_required : "Years not stated",
                          l.location,
                          l.work_arrangement && l.work_arrangement !== "unknown" ? humanize(l.work_arrangement) : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </td>
                    <td data-label="Poster">
                      {l.poster_name}
                      {l.poster_title && <div className="muted small">{l.poster_title}</div>}
                    </td>
                    <td data-label="Fit">
                      <span className={`badge badge-${FIT_TONE[l.fit] ?? "neutral"}`}>{FITS[l.fit as Fit] ?? humanize(l.fit)}</span>
                      {l.fit_notes && <div className="small">{l.fit_notes}</div>}
                    </td>
                    <td data-label="How to apply">
                      <div>{l.how_to_apply}</div>
                      <div className="small muted">{l.apply_methods.map((m) => METHODS[m as Method] ?? humanize(m)).join(", ")}</div>
                      {(l.contact_name || l.contact_email) && (
                        <div className="small">
                          Contact: {l.contact_name}
                          {l.contact_email && EMAIL.test(l.contact_email) && (
                            <>
                              {l.contact_name ? ", " : ""}
                              <a href={`mailto:${l.contact_email}`}>{l.contact_email}</a>
                            </>
                          )}
                        </div>
                      )}
                      {l.contact_notes && <div className="small muted">{l.contact_notes}</div>}
                    </td>
                    <td data-label="Links">
                      {l.apply_url ? (
                        <>
                          <ExternalLink href={l.apply_url}>Apply</ExternalLink>
                          <div className="small muted">
                            {humanize(l.apply_url_status)}
                            {l.apply_checked_at ? `, checked ${fmtDateTime(l.apply_checked_at)}` : ""}
                          </div>
                        </>
                      ) : (
                        <span className="muted">No apply link, {l.apply_methods.includes("email") ? "email" : "DM"} only</span>
                      )}
                      <div>
                        <ExternalLink href={l.post_url}>View post</ExternalLink>
                      </div>
                    </td>
                    <td data-label="Already applied">
                      {l.already_applied ? (
                        <>
                          <span className="badge badge-info">{l.applied_same_role ? "Yes, this role" : "Yes, other role"}</span>
                          <div className="small muted">{l.applied_roles}</div>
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
      <DraftsToSend />
      <MessagesSent />
    </>
  );
}
