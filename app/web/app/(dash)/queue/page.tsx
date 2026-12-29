import Link from "next/link";
import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { getMe } from "@/lib/me";
import { fmtDateTime, humanize } from "@/lib/format";
import { DbError, Empty, ExternalLink, PageHeader, Section, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Application Queue" };

const STAGES: { key: string; label: string; what: string }[] = [
  { key: "selected", label: "Selected", what: "Picked from the feed." },
  { key: "duplicate_checked", label: "Duplicate checked", what: "Searched existing applications for a match." },
  { key: "resume_selected", label: "Resume selected", what: "An approved resume version chosen." },
  { key: "materials_ready", label: "Materials ready", what: "Answers and cover letter prepared." },
  { key: "in_browser", label: "In browser", what: "Your agent is filling the form." },
  { key: "awaiting_review", label: "Awaiting your review", what: "Stopped before submit. You review and submit." },
  { key: "submitted", label: "Submitted", what: "You submitted; confirmation recorded." },
];

type Item = {
  id: string;
  stage: string;
  company: string;
  role_title: string;
  platform: string | null;
  apply_url: string | null;
  req_id: string | null;
  resume_version: string | null;
  resume_status: string | null;
  unanswered_count: number;
  needs_user_count: number;
  application_id: string | null;
  submitted_at: Date | null;
  updated_at: Date;
};

export default async function QueuePage() {
  const sql = reader();
  const me = await getMe();
  const [items, approved] = await Promise.all([
    safe(
      "queue",
      sql<Item[]>`
        select id::text, stage, company, role_title, platform, apply_url, req_id, resume_version, resume_status::text,
               coalesce(unanswered_count, 0)::int as unanswered_count, coalesce(needs_user_count, 0)::int as needs_user_count,
               application_id::text, submitted_at, updated_at
          from career.v_application_queue
         order by case when stage in ('submitted', 'abandoned') then 1 else 0 end, updated_at desc`,
    ),
    safe(
      "approved resumes",
      sql<{ n: number }[]>`select count(*)::int as n from career.resume_iterations where status = 'approved'`,
    ),
  ]);

  const counts = new Map<string, number>();
  if (items.ok) for (const i of items.data) counts.set(i.stage, (counts.get(i.stage) ?? 0) + 1);
  const approvedCount = approved.ok ? approved.data[0]?.n ?? 0 : null;

  return (
    <>
      <PageHeader
        title="Application Queue"
        next="Open the top item, finish its form on the company's site, check it, and press submit yourself."
        actions={[{ href: "/jobs?account=no&hide_applied=1", label: "Find more jobs" }]}
      >
        Postings on their way to becoming applications.{" "}
        {me.applyMode === "submit"
          ? "Your agent finishes the ones that need no account. A blocked one waits for you."
          : "Each one stops before submit, so you review the filled form and press submit yourself."}
      </PageHeader>

      <div className="notice">
        <strong>How browser-assisted completion works</strong>
        <div>
          Your agent opens the posting in your browser, fills fields from your Candidate
          Profile and <em>approved</em> answers, and {me.applyMode === "submit" ? "submits it, as you chose in Settings" : "stops at the review page"}. Sign-ins, CAPTCHAs, EEO and
          legal questions are always left for you. Every step is logged to the queue&apos;s audit trail.
        </div>
      </div>

      <div className="notice notice-warn">
        <strong>Only approved resumes can be attached</strong>
        <div>
          The database refuses to move a queue item past “Resume selected” with a resume that is not approved.{" "}
          {approvedCount === null
            ? ""
            : approvedCount === 0
              ? "No resume is approved yet, so no item can advance past that stage until you approve one in the "
              : `${approvedCount} resume ${approvedCount === 1 ? "iteration is" : "iterations are"} approved. See the `}
          {approvedCount !== null && <Link href="/resumes">Resume Versions</Link>}
          {approvedCount !== null && "."}
        </div>
      </div>

      <Section title="Stages">
        <ol className="stages">
          {STAGES.map((s) => (
            <li key={s.key}>
              <span className="count">{items.ok ? counts.get(s.key) ?? 0 : "—"}</span>
              <strong>{s.label}</strong>
              <span className="muted">{s.what}</span>
            </li>
          ))}
        </ol>
        <p className="muted small" style={{ marginTop: 8 }}>
          Items can also be <strong>blocked</strong> (needs something from you) or <strong>abandoned</strong>.
        </p>
      </Section>

      <Section title="Queue">
        {!items.ok ? (
          <DbError what="the application queue" />
        ) : items.data.length === 0 ? (
          <Empty>The queue is empty. Tell your agent which postings to pick from the Job Feed.</Empty>
        ) : (
          <div className="table-wrap stack">
            <table>
              <thead>
                <tr>
                  <th>Company / role</th>
                  <th>Stage</th>
                  <th>Platform</th>
                  <th>Resume</th>
                  <th>Open items</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {items.data.map((i) => (
                  <tr key={i.id}>
                    <td data-label="Company / role">
                      <ExternalLink href={i.apply_url}>{i.company}</ExternalLink>
                      <div className="muted small">
                        {i.role_title}
                        {i.req_id ? ` · ${i.req_id}` : ""}
                      </div>
                      {i.application_id && (
                        <Link className="small" href={`/applications/${i.application_id}`}>
                          Application record
                        </Link>
                      )}
                    </td>
                    <td data-label="Stage">
                      <StatusBadge status={i.stage} />
                      {i.submitted_at && <div className="muted small">submitted {fmtDateTime(i.submitted_at)}</div>}
                    </td>
                    <td data-label="Platform">{humanize(i.platform)}</td>
                    <td data-label="Resume">
                      {i.resume_version ? (
                        <>
                          {i.resume_version} <StatusBadge status={i.resume_status} />
                        </>
                      ) : (
                        <span className="muted">None chosen</span>
                      )}
                    </td>
                    <td data-label="Open items">
                      {i.unanswered_count + i.needs_user_count === 0 ? (
                        <span className="muted">None</span>
                      ) : (
                        <>
                          {i.unanswered_count > 0 && <div>{i.unanswered_count} unanswered</div>}
                          {i.needs_user_count > 0 && <div>{i.needs_user_count} need you</div>}
                        </>
                      )}
                    </td>
                    <td data-label="Updated" className="nowrap">
                      {fmtDateTime(i.updated_at)}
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
