import Link from "next/link";
import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { fmtCalendarDate, fmtDateTime } from "@/lib/format";
import { DbError, Empty, PageHeader, Section } from "@/components/ui";
import { getNextActions } from "@/lib/nextActions";
import { LEVEL_LABEL, LEVEL_SQL, OPEN_ROLES, type Level } from "@/lib/roleSql";
import { FeedbackThemes } from "../analytics/feedback";
import { RejectionReplies } from "./replies";

export const dynamic = "force-dynamic";
export const metadata = { title: "Insights" };

type Interest = { id: string; company: string; role: string | null; signal: string; next_at: Date | null; since: Date | null };
type FollowUp = { follow_up_id: string; due_on: Date; action_type: string; company: string | null; role: string | null; application_id: string | null; overdue: boolean };
type Quiet = { n: number };
type Role = { id: string; company: string; title: string; seniority: string | null; url: string | null; posted_at: string | null };

const SIGNAL: Record<string, string> = {
  interviewing: "Interview",
  recruiter_screen: "Recruiter screen",
  assessment: "Test sent",
  offer: "Offer",
  strength: "Personal reply",
};
const ACTION: Record<string, string> = {
  status_check: "Ask for a status update",
  thank_you_note: "Send a thank-you note",
  recruiter_reply: "Reply to the recruiter",
  prepare_interview: "Prepare for the interview",
  submit_assessment: "Submit the test",
  offer_decision: "Decide on the offer",
};

export default async function InsightsPage() {
  const sql = reader();
  const [interest, followUps, quiet, roles, levels, actions] = await Promise.all([
    safe(
      "companies showing interest",
      sql<Interest[]>`
        select v.application_id::text as id, v.company, v.role, v.effective_status as signal, v.last_status_at as since,
               (select min(i.scheduled_at) from career.interviews i
                 where i.application_id = v.application_id and i.status = 'scheduled' and i.scheduled_at > now()) as next_at
          from career.v_applications v
          join career.applications x on x.id = v.application_id
         where x.merged_into_id is null
           and v.effective_status in ('recruiter_screen', 'assessment', 'interviewing', 'offer')
           and v.last_status_at > now() - interval '60 days'
        union all
        select distinct on (f.application_id) f.application_id::text, c.name, a.role_title, 'strength', f.received_on::timestamptz, null
          from career.feedback_items f
          join career.applications a on a.id = f.application_id
          join career.companies c on c.id = a.company_id
          join career.v_applications v on v.application_id = a.id
         where f.kind = 'strength' and v.effective_status in ('applied', 'no_response')
         order by next_at nulls last, since desc nulls last`,
    ),
    safe(
      "follow-ups due",
      sql<FollowUp[]>`
        select follow_up_id::text, due_on, action_type, company, role, application_id::text, overdue
          from career.v_follow_ups_due
         where action_type <> 'status_check' and company is not null
         order by due_on desc limit 12`,
    ),
    safe(
      "quiet applications",
      sql<Quiet[]>`select count(*)::int as n from career.v_follow_ups_due where action_type = 'status_check' and company is not null`,
    ),
    safe("open roles", sql.unsafe<Role[]>(`${OPEN_ROLES} limit 10`)),
    safe("replies by role type", sql.unsafe<Level[]>(LEVEL_SQL)),
    getNextActions(),
  ]);

  const worked = levels.ok ? levels.data.filter((l) => l.positive > 0).sort((a, b) => b.positive - a.positive) : [];
  const quietCount = quiet.ok ? quiet.data[0]?.n ?? 0 : 0;

  return (
    <>
      <PageHeader title="Insights" />

      <Section title="Next actions" aside="most urgent first">
        {actions.length === 0 ? (
          <Empty>Nothing to act on yet. New replies will add actions here.</Empty>
        ) : (
          <ol className="actions">
            {actions.slice(0, 6).map((a) => (
              <li key={a.text}>
                <span className="action-text">{a.text}</span>
                <span className="action-why">{a.why}</span>
                <Link className="action-link" href={a.href}>{a.link}</Link>
              </li>
            ))}
          </ol>
        )}
      </Section>

      <h2 className="part-heading">Opportunities</h2>

      <Section title="Companies showing interest" aside="interviews, screens, tests and personal replies in the last 60 days">
        {!interest.ok ? (
          <DbError what="companies showing interest" />
        ) : interest.data.length === 0 ? (
          <Empty>No company is in conversation right now.</Empty>
        ) : (
          <ul className="convos">
            {interest.data.map((i) => (
              <li key={`${i.id}-${i.signal}`}>
                <span className="interest-signal">{SIGNAL[i.signal] ?? i.signal}</span>
                <span>
                  <Link href={`/applications/${i.id}`}>{i.company}</Link>
                  {i.role ? <span className="muted"> · {i.role}</span> : null}
                </span>
                <span className="muted nowrap">{i.next_at ? fmtDateTime(i.next_at) : i.since ? fmtCalendarDate(i.since) : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Roles to apply to" aside="open roles not yet applied to">
        <div id="roles" />
        {!roles.ok ? (
          <DbError what="open roles" />
        ) : roles.data.length === 0 ? (
          <Empty>No open role is waiting. The feed adds more each time it refreshes.</Empty>
        ) : (
          <div className="table-wrap stack">
            <table>
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Role</th>
                  <th>Level</th>
                  <th>Posted</th>
                </tr>
              </thead>
              <tbody>
                {roles.data.map((r) => (
                  <tr key={r.id}>
                    <td data-label="Company">{r.company}</td>
                    <td data-label="Role">{r.url ? <a href={r.url} target="_blank" rel="noreferrer">{r.title}</a> : r.title}</td>
                    <td data-label="Level">{r.seniority === "senior" ? "Senior" : r.seniority === "mid" ? "Mid" : r.seniority === "junior" || r.seniority === "associate" ? "Junior" : "Not stated"}</td>
                    <td data-label="Posted" className="nowrap">{r.posted_at ? fmtCalendarDate(r.posted_at.slice(0, 10)) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="lead-line"><Link href="/jobs">Open the Job Feed</Link></p>
      </Section>

      <Section title="Follow-ups due" aside="newest first">
        <div id="follow-ups" />
        {!followUps.ok ? (
          <DbError what="follow-ups" />
        ) : followUps.data.length === 0 ? (
          <Empty>Nothing due.</Empty>
        ) : (
          <ul className="convos">
            {followUps.data.map((f) => (
              <li key={f.follow_up_id}>
                <span className={f.overdue ? "interest-signal overdue" : "interest-signal"}>{f.overdue ? "Overdue" : fmtCalendarDate(f.due_on)}</span>
                <span>
                  {f.application_id ? <Link href={`/applications/${f.application_id}`}>{f.company ?? "—"}</Link> : (f.company ?? "—")}
                  <span className="muted"> · {ACTION[f.action_type] ?? f.action_type.replace(/_/g, " ")}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {quietCount > 0 && (
          <p className="lead-line">
            {quietCount} other applications have been quiet for 10 days or more. Write only where you know a person there. <Link href="/applications?status=applied#filters">See applied</Link>
          </p>
        )}
      </Section>

      <Section title="Which roles led to conversations" aside="applied 4+ days ago">
        {!levels.ok ? (
          <DbError what="replies by role type" />
        ) : worked.length === 0 ? (
          <Empty>No interview or test yet.</Empty>
        ) : (
          <ul className="convos">
            {worked.map((l) => (
              <li key={l.grp}>
                <span>{LEVEL_LABEL[l.grp] ?? l.grp}</span>
                <span className="muted">{l.positive} of {l.n} reached an interview or test</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <div id="replies" />
      <RejectionReplies />

      <div id="feedback" />
      <FeedbackThemes />

      <p className="lead-line">Rejection patterns, posting age and resume results are in <Link href="/analytics">Analytics</Link>.</p>
    </>
  );
}
