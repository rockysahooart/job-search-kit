import Link from "next/link";
import { notFound } from "next/navigation";
import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { fmtCalendarDate, fmtDate, fmtDateTime, fmtMoney, humanize } from "@/lib/format";
import {
  DbError,
  Empty,
  ExternalLink,
  PageHeader,
  Section,
  SourceRef,
  StatusBadge,
  VerificationTag,
} from "@/components/ui";

// Plain-language reasons an email was attached to this application.
const MATCH_TEXT: Record<string, string> = {
  exact: "Matched by company and role",
  company_recent: "Matched to the most recent application at this company",
  adopted_unknown_role: "Matched by company; the email did not name the role",
  created: "Started this application",
};

export const dynamic = "force-dynamic";
export const metadata = { title: "Application" };

type App = {
  application_id: string;
  company: string;
  role: string;
  status: string;
  effective_status: string;
  applied_at: Date | null;
  applied_at_verification: string;
  first_seen_at: Date;
  last_status_at: Date | null;
  source: string | null;
  resume_version: string | null;
  resume_iteration: string | null;
  strategy_family: string | null;
  strategy_name: string | null;
  resume_verification: string;
  origin: string;
  verification: string;
  source_ref: string | null;
  field_provenance: Record<string, { v?: string; how?: string; ref?: string }> | null;
  link: string | null;
  folder_path: string | null;
  notes: string | null;
  view_url: string | null;
};
type Event = {
  event_id: string;
  occurred_at: Date;
  event_type: string;
  to_status: string | null;
  verification: string;
  source_kind: string;
  source_ref: string | null;
  evidence: string | null;
  match: string | null;
  view_url: string | null;
};
type Interview = {
  id: string;
  round: number | null;
  interview_type: string | null;
  scheduled_at: Date | null;
  duration_min: number | null;
  interviewers: string | null;
  status: string;
  outcome: string | null;
  notes: string | null;
  verification: string;
  source_ref: string | null;
  view_url: string | null;
};
type Offer = {
  id: string;
  received_at: Date | null;
  base_salary: number | null;
  currency: string | null;
  bonus: string | null;
  equity: string | null;
  start_date: Date | null;
  decision_deadline: Date | null;
  status: string;
  notes: string | null;
  verification: string;
  source_ref: string | null;
  view_url: string | null;
};

export default async function ApplicationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) notFound();
  const sql = reader();

  const [app, events, interviews, offers] = await Promise.all([
    safe(
      "application",
      sql<App[]>`
        select v.application_id::text, v.company, v.role, v.status::text, v.effective_status, v.applied_at,
               v.applied_at_verification::text, v.first_seen_at, v.last_status_at, v.source, v.resume_version,
               v.resume_iteration, v.strategy_family, v.strategy_name, v.resume_verification::text, v.origin::text,
               v.verification::text, v.source_ref, v.field_provenance, v.link, v.folder_path, v.notes, g.view_url
          from career.v_applications v
          left join career.gmail_messages g on 'gmail:' || g.message_id = v.source_ref
         where v.application_id = ${id}::bigint`,
    ),
    safe(
      "timeline",
      sql<Event[]>`
        select event_id::text, occurred_at, event_type::text, to_status::text, verification::text, source_kind::text,
               source_ref, evidence, match, view_url
          from career.v_timeline where application_id = ${id}::bigint
         order by occurred_at desc, event_id desc`,
    ),
    safe(
      "interviews",
      sql<Interview[]>`
        select i.id::text, i.round, i.interview_type, i.scheduled_at, i.duration_min, i.interviewers, i.status, i.outcome,
               i.notes, i.verification::text, i.source_ref, g.view_url
          from career.interviews i
          left join career.gmail_messages g on g.message_id = i.gmail_message_id
         where i.application_id = ${id}::bigint
         order by i.scheduled_at nulls last, i.id`,
    ),
    safe(
      "offers",
      sql<Offer[]>`
        select o.id::text, o.received_at, o.base_salary, o.currency, o.bonus, o.equity, o.start_date, o.decision_deadline,
               o.status, o.notes, o.verification::text, o.source_ref, g.view_url
          from career.offers o
          left join career.gmail_messages g on g.message_id = o.gmail_message_id
         where o.application_id = ${id}::bigint
         order by o.received_at nulls last, o.id`,
    ),
  ]);

  if (!app.ok) {
    return (
      <>
        <PageHeader title="Application" />
        <DbError what="this application" />
      </>
    );
  }
  const a = app.data[0];
  if (!a) notFound();

  const provenance = Object.entries(a.field_provenance ?? {});

  return (
    <>
      <p className="small">
        <Link href="/applications">← Applications</Link>
      </p>
      <PageHeader title={a.company} actions={[{ href: "/applications", label: "← All applications" }]}>
        <div className="row">
          <span>{a.role}</span>
          <StatusBadge status={a.effective_status} />
          <VerificationTag v={a.verification} />
          <SourceRef sourceRef={a.source_ref} viewUrl={a.view_url} />
        </div>
      </PageHeader>

      <div className="grid grid-2">
        <div className="card">
          <dl className="kv">
            <dt>Status</dt>
            <dd>
              {humanize(a.status)}
              {a.last_status_at && <span className="muted"> since {fmtDateTime(a.last_status_at)}</span>}
              {a.effective_status !== a.status && (
                <div className="muted small">Shown as “No response”: applied with no update for 45 days.</div>
              )}
            </dd>
            <dt>Applied</dt>
            <dd>
              {a.applied_at ? fmtDateTime(a.applied_at) : <span className="muted">Unknown</span>}{" "}
              <VerificationTag v={a.applied_at_verification} />
            </dd>
            <dt>First seen</dt>
            <dd>{fmtDateTime(a.first_seen_at)}</dd>
            <dt>Recorded via</dt>
            <dd>{humanize(a.origin)}</dd>
            <dt>Source</dt>
            <dd>{a.source ? humanize(a.source) : <span className="muted">Not recorded</span>}</dd>
            <dt>Posting</dt>
            <dd>{a.link ? <ExternalLink href={a.link}>Open posting</ExternalLink> : <span className="muted">No link</span>}</dd>
          </dl>
        </div>
        <div className="card">
          <dl className="kv">
            <dt>Resume</dt>
            <dd>
              {a.resume_version ?? <span className="muted">Not recorded</span>} <VerificationTag v={a.resume_verification} />
              {a.strategy_family && (
                <div className="muted small">
                  Strategy {a.strategy_family} · {a.strategy_name}
                </div>
              )}
            </dd>
            <dt>Folder</dt>
            <dd>{a.folder_path ? <code>{a.folder_path}</code> : <span className="muted">—</span>}</dd>
            <dt>Notes</dt>
            <dd>{a.notes ?? <span className="muted">—</span>}</dd>
            {provenance.length > 0 && (
              <>
                <dt>Field sources</dt>
                <dd>
                  <ul className="plain small">
                    {provenance.map(([field, p]) => (
                      <li key={field}>
                        {humanize(field)}: <VerificationTag v={p?.v} /> {p?.how && <span className="muted">{p.how}</span>}{" "}
                        {p?.ref?.startsWith("gmail:") ? <span className="muted">from an email</span> : null}
                      </li>
                    ))}
                  </ul>
                </dd>
              </>
            )}
          </dl>
        </div>
      </div>

      <Section title="Timeline" aside="Newest first. Each event cites its source.">
        {!events.ok ? (
          <DbError what="the timeline" />
        ) : events.data.length === 0 ? (
          <Empty>No events recorded.</Empty>
        ) : (
          <div className="card">
            <ol className="timeline">
              {events.data.map((e) => (
                <li key={e.event_id}>
                  <div className="timeline-head">
                    <strong>{humanize(e.event_type)}</strong>
                    {e.to_status && <StatusBadge status={e.to_status} />}
                    <span className="muted small">{fmtDateTime(e.occurred_at)}</span>
                    <VerificationTag v={e.verification} />
                    <SourceRef sourceRef={e.source_ref} viewUrl={e.view_url} />
                  </div>
                  {e.evidence && <div className="evidence">“{e.evidence}”</div>}
                  {e.match && e.verification !== "verified" && (
                    <div className="muted small">{MATCH_TEXT[e.match] ?? "Matched to this application"}</div>
                  )}
                </li>
              ))}
            </ol>
          </div>
        )}
      </Section>

      <Section title="Interviews">
        {!interviews.ok ? (
          <DbError what="interviews" />
        ) : interviews.data.length === 0 ? (
          <Empty>No interviews recorded for this application.</Empty>
        ) : (
          <div className="table-wrap stack">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Type</th>
                  <th>Interviewers</th>
                  <th>Status</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {interviews.data.map((i) => (
                  <tr key={i.id}>
                    <td data-label="When" className="nowrap">
                      {fmtDateTime(i.scheduled_at, "Not scheduled")}
                      {i.duration_min != null && <div className="muted small">{i.duration_min} min</div>}
                    </td>
                    <td data-label="Type">
                      {humanize(i.interview_type)}
                      {i.round ? ` · round ${i.round}` : ""}
                    </td>
                    <td data-label="Interviewers">{i.interviewers ?? <span className="muted">—</span>}</td>
                    <td data-label="Status">
                      <StatusBadge status={i.status} />
                      {i.outcome && <div className="muted small">Outcome: {humanize(i.outcome)}</div>}
                    </td>
                    <td data-label="Source">
                      <div className="row">
                        <VerificationTag v={i.verification} />
                        <SourceRef sourceRef={i.source_ref} viewUrl={i.view_url} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Offers">
        {!offers.ok ? (
          <DbError what="offers" />
        ) : offers.data.length === 0 ? (
          <Empty>No offers recorded for this application.</Empty>
        ) : (
          offers.data.map((o) => (
            <div className="card" key={o.id}>
              <div className="row" style={{ marginBottom: 8 }}>
                <StatusBadge status={o.status} />
                <VerificationTag v={o.verification} />
                <SourceRef sourceRef={o.source_ref} viewUrl={o.view_url} />
              </div>
              <dl className="kv">
                <dt>Received</dt>
                <dd>{fmtDate(o.received_at)}</dd>
                <dt>Base salary</dt>
                <dd>{fmtMoney(o.base_salary, o.currency ?? "USD")}</dd>
                <dt>Bonus</dt>
                <dd>{o.bonus ?? "—"}</dd>
                <dt>Equity</dt>
                <dd>{o.equity ?? "—"}</dd>
                <dt>Start date</dt>
                <dd>{fmtCalendarDate(o.start_date)}</dd>
                <dt>Decide by</dt>
                <dd>{fmtCalendarDate(o.decision_deadline)}</dd>
                {o.notes && (
                  <>
                    <dt>Notes</dt>
                    <dd>{o.notes}</dd>
                  </>
                )}
              </dl>
            </div>
          ))
        )}
      </Section>
    </>
  );
}
