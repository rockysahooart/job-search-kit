import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { getMe, times } from "@/lib/me";
import { fmtDateTime, fmtRelative, humanize } from "@/lib/format";
import { DbError, Empty, PageHeader, Section, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Integrations" };

type SyncState = {
  mailbox: string;
  cursor_at: Date | null;
  last_success_at: Date | null;
  backfill_completed_at: Date | null;
  backfill_oldest_at: Date | null;
  overlap_days: number;
  query_count: number;
};
type Run = {
  id: string;
  mailbox: string;
  mode: string;
  status: string;
  started_at: Date;
  finished_at: Date | null;
  messages_in: number;
  messages_new: number;
  applications_created: number;
  applications_matched: number;
  events_created: number;
  needs_review: number;
  error_count: number;
};
type Review = { kind: string; n: number };

export default async function IntegrationsPage() {
  const sql = reader();
  const started = Date.now();
  const [ping, state, runs, review, me, figma] = await Promise.all([
    safe("ping", sql<{ now: Date; role: string }[]>`select now(), current_user as role`),
    safe(
      "sync state",
      sql<SyncState[]>`
        select mailbox,
               case when cursor_internal_ms is not null then to_timestamp(cursor_internal_ms / 1000.0) end as cursor_at,
               last_success_at, backfill_completed_at, backfill_oldest_at, overlap_days,
               jsonb_array_length(queries)::int as query_count
          from career.gmail_sync_state order by mailbox`,
    ),
    safe(
      "sync runs",
      sql<Run[]>`
        select id::text, mailbox, mode, status, started_at, finished_at, messages_in, messages_new,
               applications_created, applications_matched, events_created, needs_review,
               jsonb_array_length(errors)::int as error_count
          from career.gmail_sync_runs order by started_at desc limit 10`,
    ),
    safe("needs review", sql<Review[]>`select kind, count(*)::int as n from career.v_needs_review group by kind order by kind`),
    getMe(),
    safe(
      "figma files",
      sql<{ figma_file_key: string; iterations: number }[]>`
        select figma_file_key, count(*)::int as iterations from career.resume_iterations
         where figma_file_key is not null group by figma_file_key order by iterations desc`,
    ),
  ]);
  const latencyMs = Date.now() - started;
  const reviewTotal = review.ok ? review.data.reduce((s, r) => s + r.n, 0) : 0;

  return (
    <>
      <PageHeader title="Integrations" next="Nothing to do here day to day. Check this page if Gmail updates stop arriving.">What this workspace connects to, and which parts run from this app.</PageHeader>

      <Section title="Gmail" aside="run by your agent">
        {!state.ok ? (
          <DbError what="Gmail sync state" />
        ) : state.data.length === 0 ? (
          <Empty>No mailbox configured yet. The first sync run creates it.</Empty>
        ) : (
          state.data.map((s) => (
            <div className="card" key={s.mailbox}>
              <dl className="kv">
                <dt>Mailbox</dt>
                <dd>{s.mailbox}</dd>
                <dt>Last success</dt>
                <dd>
                  {s.last_success_at ? (
                    <>
                      {fmtDateTime(s.last_success_at)} <span className="muted">({fmtRelative(s.last_success_at)})</span>
                    </>
                  ) : (
                    <span className="muted">Never completed</span>
                  )}
                </dd>
                <dt>Cursor</dt>
                <dd>{s.cursor_at ? `Newest message ingested ${fmtDateTime(s.cursor_at)}` : <span className="muted">Not set</span>}</dd>
                <dt>Backfill</dt>
                <dd>
                  {s.backfill_completed_at ? `Completed ${fmtDateTime(s.backfill_completed_at)}` : "Not completed"}
                  {s.backfill_oldest_at && <span className="muted"> · back to {fmtDateTime(s.backfill_oldest_at)}</span>}
                </dd>
                <dt>Overlap</dt>
                <dd>
                  {s.overlap_days} days · {s.query_count} {s.query_count === 1 ? "query" : "queries"}
                </dd>
                <dt>Needs review</dt>
                <dd>
                  {!review.ok ? (
                    "—"
                  ) : reviewTotal === 0 ? (
                    "Nothing to review"
                  ) : (
                    <>
                      <strong>{reviewTotal}</strong>{" "}
                      <span className="muted">({review.data.map((r) => `${r.n} ${humanize(r.kind).toLowerCase()}`).join(", ")})</span>
                    </>
                  )}
                </dd>
              </dl>
            </div>
          ))
        )}

        <h3 style={{ margin: "16px 0 8px" }}>Last 10 runs</h3>
        {!runs.ok ? (
          <DbError what="sync runs" />
        ) : runs.data.length === 0 ? (
          <Empty>No sync runs yet.</Empty>
        ) : (
          <div className="table-wrap stack">
            <table>
              <thead>
                <tr>
                  <th>Started</th>
                  <th>Mode</th>
                  <th>Status</th>
                  <th className="num">Messages</th>
                  <th className="num">Apps new / matched</th>
                  <th className="num">Events</th>
                  <th className="num">Review</th>
                  <th className="num">Errors</th>
                </tr>
              </thead>
              <tbody>
                {runs.data.map((r) => (
                  <tr key={r.id}>
                    <td data-label="Started" className="nowrap">
                      {fmtDateTime(r.started_at)}
                      <div className="muted small">{r.finished_at ? `finished ${fmtDateTime(r.finished_at)}` : "not finished"}</div>
                    </td>
                    <td data-label="Mode">{humanize(r.mode)}</td>
                    <td data-label="Status">
                      <StatusBadge status={r.status} />
                    </td>
                    <td data-label="Messages" className="num">
                      {r.messages_in} <span className="muted small">({r.messages_new} new)</span>
                    </td>
                    <td data-label="Apps new / matched" className="num">
                      {r.applications_created} / {r.applications_matched}
                    </td>
                    <td data-label="Events" className="num">{r.events_created}</td>
                    <td data-label="Review" className="num">{r.needs_review}</td>
                    <td data-label="Errors" className="num">
                      {r.error_count > 0 ? <span className="badge badge-bad">{r.error_count}</span> : 0}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <div className="grid grid-2">
        <Section title="Database">
          <div className="card">
            {ping.ok ? (
              <>
                <p>
                  <span className="badge badge-good">Reachable</span>{" "}
                  <span className="muted small">{latencyMs} ms for this page&apos;s queries</span>
                </p>
                <dl className="kv">
                  <dt>Connection</dt>
                  <dd>{process.env.CAREER_DB_SSL === "disable" ? "On this computer only" : "Cloud, over TLS"}, read-only role</dd>
                  <dt>Database time</dt>
                  <dd>{fmtDateTime(ping.data[0]?.now)}</dd>
                </dl>
              </>
            ) : (
              <p>
                <span className="badge badge-bad">Unreachable</span> The read-only role could not run a query.
              </p>
            )}
          </div>
        </Section>

        <Section title="Scheduled updates">
          <div className="card">
            <dl className="kv">
              <dt>Job feed</dt>
              <dd>{me.feedTimes.length > 0 ? `Every day at ${times(me.feedTimes)}` : "Not scheduled"}</dd>
              <dt>Gmail sync</dt>
              <dd>{me.gmailTimes.length > 0 ? `Every day at ${times(me.gmailTimes)}` : "Not scheduled"}</dd>
            </dl>
            <p className="muted small">They run while this computer is awake. Ask your agent to change the times.</p>
          </div>
        </Section>

        <Section title="Resume designs">
          <div className="card">
            {!figma.ok ? (
              <DbError what="design files" />
            ) : figma.data.length === 0 ? (
              <p className="muted">No Figma file linked. Resumes can also be built straight from your profile.</p>
            ) : (
              <ul className="plain">
                {figma.data.map((f) => (
                  <li key={f.figma_file_key}>
                    <a href={`https://www.figma.com/design/${encodeURIComponent(f.figma_file_key)}`} target="_blank" rel="noopener noreferrer">
                      Figma file
                    </a>{" "}
                    <span className="muted">
                      ({f.iterations} {f.iterations === 1 ? "resume" : "resumes"})
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Section>

        <Section title="Browser">
          <div className="card">
            <p>Your agent works in your own browser: it fills applications that need no account, and reads LinkedIn while you are signed in.</p>
            <p className="muted small">Sign-ins, CAPTCHAs and legal questions stay with you.</p>
          </div>
        </Section>
      </div>
    </>
  );
}
