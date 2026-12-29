import Link from "next/link";
import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { fmtCalendarDate, fmtDate, fmtDateTime, fmtRelative, humanize, num } from "@/lib/format";
import { getHeadline, headlineHint } from "@/lib/headline";
import { CopyField } from "@/components/CopyField";
import { contactOf, getMe } from "@/lib/me";
import { getNextActions } from "@/lib/nextActions";
import { TZ } from "@/lib/tz";
import { PrepTimeline, type PrepItem } from "./PrepTimeline";
import { Bar, DbError, Empty, PageHeader, Section, SourceRef, Stat, StatusBadge, VerificationTag, LeadFigure } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Overview" };

type Weekly = {
  week_start: string;
  week_end: string;
  applied: number;
  rejected: number;
  interview_invites: number;
  offers: number;
  recruiter_messages: number;
  interviews_next_7d: number;
  follow_ups_due: number;
  active_pipeline: number;
  gmail_last_synced: Date | null;
};
type Pipeline = { status: string; applications: number };
type Conversation = { id: string; company: string; role: string | null; status: string; since: Date | null };
type Momentum = { in_play: number; sent_30d: number; sent_10d: number };
type Interview = {
  id: string;
  scheduled_at: Date;
  interview_type: string | null;
  round: number | null;
  status: string;
  verification: string;
  source_ref: string | null;
  view_url: string | null;
  company: string;
  role: string;
  application_id: string;
  interviewers: string | null;
  duration_min: number | null;
  join_url: string | null;
  join_details: string | null;
  prep: PrepItem[] | null;
  has_study: boolean;
};
type FollowUp = {
  follow_up_id: string;
  due_on: Date;
  action_type: string;
  company: string | null;
  role: string | null;
  status: string | null;
  notes: string | null;
  application_id: string | null;
  overdue: boolean;
};
type Sync = {
  mailbox: string;
  last_success_at: Date | null;
  backfill_completed_at: Date | null;
  last_run_status: string | null;
  last_run_started: Date | null;
};

export default async function OverviewPage() {
  const sql = reader();

  const [weekly, pipeline, interviews, followUps, sync, conversations, momentum, headline, resume, me, actions, core] = await Promise.all([
    safe(
      "weekly",
      sql<Weekly[]>`
        select week_start::text, week_end::text, applied::int, rejected::int, interview_invites::int, offers::int,
               recruiter_messages::int, interviews_next_7d::int, follow_ups_due::int, active_pipeline::int,
               gmail_last_synced
          from career.v_weekly_summary`,
    ),
    safe("pipeline", sql<Pipeline[]>`select status, applications::int from career.v_pipeline`),
    safe(
      "upcoming interviews",
      sql<Interview[]>`
        select i.id::text, i.scheduled_at, i.interview_type, i.round, i.status, i.verification::text, i.source_ref,
               i.interviewers, i.duration_min, i.join_url, i.join_details, i.prep, i.study <> '{}'::jsonb as has_study,
               g.view_url, c.name as company, coalesce(a.role_title, '(role unknown)') as role, a.id::text as application_id
          from career.interviews i
          join career.applications a on a.id = i.application_id
          join career.companies c on c.id = a.company_id
          left join career.gmail_messages g on g.message_id = i.gmail_message_id
         where i.scheduled_at >= now() - interval '1 hour' and a.merged_into_id is null and i.status not in ('cancelled', 'completed', 'no_show')
         order by i.scheduled_at
         limit 10`,
    ),
    safe(
      "follow-ups",
      sql<FollowUp[]>`
        select follow_up_id::text, due_on, action_type, company, role, status::text, notes,
               application_id::text, overdue
          from career.v_follow_ups_due`,
    ),
    safe(
      "gmail sync",
      sql<Sync[]>`
        select s.mailbox, s.last_success_at, s.backfill_completed_at, r.status as last_run_status, r.started_at as last_run_started
          from career.gmail_sync_state s
          left join lateral (select status, started_at from career.gmail_sync_runs
                              where mailbox = s.mailbox order by started_at desc limit 1) r on true
         order by s.mailbox`,
    ),
    // Open conversations: every application past "applied" that is still alive.
    safe(
      "open conversations",
      sql<Conversation[]>`
        select v.application_id::text as id, v.company, v.role, v.effective_status as status, v.last_status_at as since
          from career.v_applications v
         where v.effective_status in ('recruiter_screen', 'assessment', 'interviewing', 'offer', 'accepted')
           and coalesce(v.last_status_at, v.applied_at, v.first_seen_at) >= now() - interval '60 days'
         order by array_position(array['accepted','offer','interviewing','assessment','recruiter_screen'], v.effective_status),
                  v.last_status_at desc nulls last`,
    ),
    safe(
      "momentum",
      sql<Momentum[]>`
        select count(*) filter (where v.effective_status = 'applied')::int as in_play,
               count(*) filter (where v.applied_at >= now() - interval '30 days'
                                  and v.effective_status not in ('researching', 'started'))::int as sent_30d,
               count(*) filter (where v.applied_at >= now() - interval '10 days'
                                  and v.effective_status not in ('researching', 'started'))::int as sent_10d
          from career.v_applications v
          join career.applications a on a.id = v.application_id
         where a.merged_into_id is null`,
    ),
    getHeadline(),
    // The current resume: the newest approved base version with a stored PDF.
    safe(
      "current resume",
      sql<{ file_id: string; label: string; filename: string }[]>`
        select f.id::text as file_id, v.label, f.filename
          from career.resume_versions v
          join career.resume_files f on f.resume_version_id = v.id and f.format = 'pdf'
         where v.kind = 'base' and v.status = 'approved'
         order by v.id desc
         limit 1`,
    ),
    getMe(),
    getNextActions(),
    safe(
      "core counts",
      sql<{ ready: number; account_leads: number; linkedin_leads: number; resume_versions: number }[]>`select * from career.v_core_counts`,
    ),
  ]);
  const core0 = core.ok ? core.data[0] : undefined;
  const hl = headline.ok ? headline.data[0] : undefined;
  // The next interview in the coming two weeks leads the page.
  const nextInterview = interviews.ok
    ? interviews.data.find((i) => new Date(i.scheduled_at).getTime() - Date.now() < 14 * 86400000)
    : undefined;

  const w = weekly.ok ? weekly.data[0] : undefined;
  const m = momentum.ok ? momentum.data[0] : undefined;
  const convos = conversations.ok ? conversations.data : [];
  const pipeMax = pipeline.ok ? Math.max(0, ...pipeline.data.map((p) => num(p.applications))) : 0;
  const pipeTotal = pipeline.ok ? pipeline.data.reduce((s, p) => s + num(p.applications), 0) : 0;

  return (
    <>
      <PageHeader title="Overview" />

      {nextInterview ? <NextInterview i={nextInterview} /> : null}

      <div className="stats stats-core">
        <Stat tone="green" href="/jobs?no_account=1&hide_applied=1" label="Ready to apply" value={core0?.ready ?? "—"} hint="No account needed" />
        <Stat tone="orange" href="/account-leads" label="Account needed" value={core0?.account_leads ?? "—"} hint="Yours to finish" />
        <Stat tone="purple" href="/linkedin" label="LinkedIn leads" value={core0?.linkedin_leads ?? "—"} hint="From hiring posts" />
        <Stat tone="green" href="/resumes" label="Resume versions" value={core0?.resume_versions ?? "—"} hint="Every one kept" />
      </div>

      {actions.length > 0 ? (
        <Section title="What to do next" aside="from your interviews, inbox and results">
          <ol className="actions">
            {actions.slice(0, 3).map((a) => (
              <li key={a.text}>
                <span className="action-text">{a.text}</span>
                <span className="action-why">{a.why}</span>
                <Link className="action-link" href={a.href}>{a.link}</Link>
              </li>
            ))}
          </ol>
          {actions.length > 3 ? (
            <p className="lead-line">
              <Link href="/insights">See all insights</Link>
            </p>
          ) : null}
        </Section>
      ) : null}

      <LeadFigure href="/applications#filters" value={hl ? `${hl.jobs.toLocaleString("en-US")} jobs` : "—"} label={headlineHint(hl)} />
      <div className="stats stats-lead">
          <Stat tone="purple" href="/applications?status=recruiter_screen,assessment,interviewing,offer,accepted#filters" label="In conversation" value={convos.length} />
          <Stat tone="green" href="/applications?status=applied#filters" label="Still in play" value={m?.in_play ?? "—"} />
          <Stat tone="orange" href="/applications?status=applied,recruiter_screen,assessment,interviewing,offer,accepted,rejected,withdrawn,no_response&since=10d#filters" label="Sent in 10 days" value={m?.sent_10d ?? "—"} />
          <Stat tone="green" label="Interviews soon" value={w?.interviews_next_7d ?? "—"} />
      </div>
      <div className="resume-cta">
        {resume.ok && resume.data[0] ? (
          <>
            <a className="cta-download" href={`/api/resume-files/${resume.data[0].file_id}`} download>
            <span aria-hidden="true">↓</span> Download my resume (PDF)
            </a>
            <span className="muted">Version {resume.data[0].label}</span>
          </>
        ) : resume.ok ? null : (
          <DbError what="current resume" />
        )}
      </div>

      <Section title="Open conversations">
        {!conversations.ok ? (
          <DbError what="open conversations" />
        ) : convos.length === 0 ? (
          <Empty>No open conversations yet.</Empty>
        ) : (
          <ul className="convos">
            {convos.map((c) => (
              <li key={c.id}>
                <StatusBadge status={c.status} />
                <span>
                  <Link href={`/applications/${c.id}`}>{c.company}</Link>
                  {c.role ? <span className="muted small"> · {c.role}</span> : null}
                </span>
                {c.since ? <span className="muted small nowrap">{fmtRelative(c.since)}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <details className="more">
        <summary>Show more</summary>

      <section className="quick-kit" aria-label="Resume and contact details">
        <div className="quick-copy">
          <h2 className="quick-copy-title">Quick copy</h2>
          <ul>
            {contactOf(me).map((c) => (
              <CopyField key={c.label} label={c.label} value={c.value} />
            ))}
          </ul>
        </div>
      </section>

      <Section title="Upcoming interviews">
        {!interviews.ok ? (
          <DbError what="interviews" />
        ) : interviews.data.length === 0 ? (
          <Empty>No interviews scheduled.</Empty>
        ) : (
          <div className="table-wrap stack">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Company / role</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {interviews.data.map((i) => (
                  <tr key={i.id}>
                    <td data-label="When" className="nowrap">
                      {fmtDateTime(i.scheduled_at)}
                    </td>
                    <td data-label="Company / role">
                      <Link href={`/applications/${i.application_id}`}>{i.company}</Link>
                      <div className="muted small">{i.role}</div>
                    </td>
                    <td data-label="Type">
                      {humanize(i.interview_type)}
                      {i.round ? ` · round ${i.round}` : ""}
                    </td>
                    <td data-label="Status">
                      <StatusBadge status={i.status} />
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

      <Section title="Follow-ups due">
        {!followUps.ok ? (
          <DbError what="follow-ups" />
        ) : followUps.data.length === 0 ? (
          <Empty>Nothing due.</Empty>
        ) : (
          <div className="table-wrap stack">
            <table>
              <thead>
                <tr>
                  <th>Due</th>
                  <th>Action</th>
                  <th>Company / role</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {followUps.data.map((f) => (
                  <tr key={f.follow_up_id}>
                    <td data-label="Due" className="nowrap">
                      {fmtCalendarDate(f.due_on)} {f.overdue && <span className="badge badge-bad">Overdue</span>}
                    </td>
                    <td data-label="Action">{humanize(f.action_type)}</td>
                    <td data-label="Company / role">
                      {f.application_id ? (
                        <Link href={`/applications/${f.application_id}`}>{f.company ?? "—"}</Link>
                      ) : (
                        (f.company ?? "—")
                      )}
                      {f.role && <div className="muted small">{f.role}</div>}
                    </td>
                    <td data-label="Notes">{f.notes ?? <span className="muted">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      <Section title="Last 7 days" aside={w ? `${fmtCalendarDate(w.week_start)} – ${fmtCalendarDate(w.week_end)}` : undefined}>
        {!weekly.ok ? (
          <DbError what="the weekly summary" />
        ) : !w ? (
          <Empty>No summary available.</Empty>
        ) : (
          <div className="stats">
            <Stat tone="orange" label="Applied" value={w.applied} />
            <Stat tone="green" label="Interview invites" value={w.interview_invites} />
            <Stat tone="green" label="Recruiter messages" value={w.recruiter_messages} />
            <Stat tone="green" label="Offers" value={w.offers} />
            <Stat tone="orange" label="Active pipeline" value={w.active_pipeline} hint="applied through offer" />
            <Stat tone="orange" label="Follow-ups due" value={w.follow_ups_due} />
            <Stat tone="red" href="/analytics#rejections" label="Rejections" value={w.rejected} />
          </div>
        )}
      </Section>

      <div className="grid grid-2">
        <Section title="Pipeline" aside={pipeline.ok ? `${pipeTotal} applications` : undefined}>
          {!pipeline.ok ? (
            <DbError what="the pipeline" />
          ) : pipeline.data.length === 0 ? (
            <Empty>No applications yet.</Empty>
          ) : (
            <div className="card pipeline">
              {pipeline.data.map((p) => (
                <div className="pipeline-row" key={p.status}>
                  <Link href={`/applications?status=${encodeURIComponent(p.status)}`}>
                    <StatusBadge status={p.status} />
                  </Link>
                  <Bar value={num(p.applications)} max={pipeMax} />
                  <span className="num">{p.applications}</span>
                </div>
              ))}
              <p className="muted small">“No response” = applied with no update for 45 days.</p>
            </div>
          )}
        </Section>

        <Section title="Last Gmail sync">
          {!sync.ok ? (
            <DbError what="Gmail sync state" />
          ) : sync.data.length === 0 ? (
            <Empty>No mailbox configured. The first sync creates it.</Empty>
          ) : (
            sync.data.map((s) => (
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
                  <dt>Backfill</dt>
                  <dd>{s.backfill_completed_at ? `Completed ${fmtDate(s.backfill_completed_at)}` : "Not completed"}</dd>
                  <dt>Latest run</dt>
                  <dd>
                    {s.last_run_status ? (
                      <>
                        <StatusBadge status={s.last_run_status} />{" "}
                        <span className="muted">started {fmtDateTime(s.last_run_started)}</span>
                      </>
                    ) : (
                      <span className="muted">None</span>
                    )}
                  </dd>
                </dl>
                <p className="small muted" style={{ marginTop: 8 }}>
                  Your agent runs the sync; this page only shows it.{" "}
                  <Link href="/integrations">Run history</Link>
                </p>
              </div>
            ))
          )}
        </Section>
      </div>
      </details>
    </>
  );
}

const zoneName = (d: Date) =>
  new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "short" }).formatToParts(d).find((p) => p.type === "timeZoneName")?.value ?? "";
function dayKey(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
}
function whenLine(start: Date, minutes: number | null): string {
  const s = new Date(start);
  const day = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric" }).format(s);
  const t = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(d);
  const end = minutes ? new Date(s.getTime() + minutes * 60000) : null;
  const today = dayKey(new Date());
  const tomorrow = dayKey(new Date(Date.now() + 86400000));
  const rel = dayKey(s) === today ? "Today, " : dayKey(s) === tomorrow ? "Tomorrow, " : "";
  return `${rel}${day} · ${t(s)}${end ? `–${t(end)}` : ""} ${zoneName(s)}`;
}

function NextInterview({ i }: { i: Interview }) {
  const prep = Array.isArray(i.prep) ? i.prep : [];
  return (
    <section className="next-interview" aria-labelledby="next-interview-title">
      <div className="interview-card">
        <p className="interview-kicker">Next interview{i.round ? ` · round ${i.round}` : ""}</p>
        <h2 id="next-interview-title" className="interview-company">
          <Link href={`/applications/${i.application_id}`}>{i.company}</Link>
        </h2>
        <p className="interview-muted">{i.role}</p>
        <dl className="interview-facts">
          <div>
            <dt>When</dt>
            <dd>{whenLine(i.scheduled_at, i.duration_min)}</dd>
          </div>
          {i.interviewers ? (
            <div>
              <dt>With</dt>
              <dd>{i.interviewers}</dd>
            </div>
          ) : null}
          {i.join_details ? (
            <div>
              <dt>Call</dt>
              <dd>{i.join_details}</dd>
            </div>
          ) : null}
        </dl>
        <div className="interview-actions">
          {i.join_url ? (
            <a className="btn btn-primary" href={i.join_url} target="_blank" rel="noopener noreferrer">
              Join the call
            </a>
          ) : null}
          {i.view_url ? (
            <a className="btn" href={i.view_url} target="_blank" rel="noopener noreferrer">
              Open the invite
            </a>
          ) : null}
          {i.has_study ? (
            <Link className="btn" href={`/study?interview=${i.id}`}>
              Study guide
            </Link>
          ) : null}
          <Link className="btn" href={`/applications/${i.application_id}`}>
            Open the application
          </Link>
        </div>
      </div>
      {prep.length ? (
        <PrepTimeline interviewId={i.id} items={prep} />
      ) : (
        <p className="interview-muted">No preparation steps yet. Ask your agent to prepare this interview.</p>
      )}
    </section>
  );
}
