import Link from "next/link";
import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { DbError, Empty, PageHeader, Section } from "@/components/ui";
import { parseStudy } from "@/lib/study";
import { TZ } from "@/lib/tz";
import { StudyGuide } from "./StudyGuide";

export const dynamic = "force-dynamic";
export const metadata = { title: "Interview Study Guide" };

type Interview = {
  id: string;
  scheduled_at: Date;
  interview_type: string | null;
  round: number | null;
  status: string;
  interviewers: string | null;
  duration_min: number | null;
  join_url: string | null;
  join_details: string | null;
  company: string;
  role: string;
  application_id: string;
  study: unknown;
};

const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
function whenLine(start: Date, minutes: number | null): string {
  const s = new Date(start);
  const day = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric" }).format(s);
  const t = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(d);
  const end = minutes ? new Date(s.getTime() + minutes * 60000) : null;
  const rel = dayKey(s) === dayKey(new Date()) ? "Today, " : dayKey(s) === dayKey(new Date(Date.now() + 86400000)) ? "Tomorrow, " : "";
  return `${rel}${day} · ${t(s)}${end ? `–${t(end)}` : ""}`;
}
const TYPE: Record<string, string> = { technical: "Technical", recruiter_screen: "Recruiter screen", hiring_manager: "Hiring manager", panel: "Panel" };

export default async function StudyPage({ searchParams }: { searchParams: Promise<{ interview?: string }> }) {
  const { interview } = await searchParams;
  const wanted = interview && /^\d{1,18}$/.test(interview) ? interview : null;
  const sql = reader();
  // The interview asked for, or the next one that has a guide.
  const rows = await safe(
    "study interview",
    sql<Interview[]>`
      select i.id::text, i.scheduled_at, i.interview_type, i.round, i.status, i.interviewers, i.duration_min,
             i.join_url, i.join_details, c.name as company, coalesce(a.role_title, '(role unknown)') as role,
             a.id::text as application_id, i.study
        from career.interviews i
        join career.applications a on a.id = i.application_id
        join career.companies c on c.id = a.company_id
       where i.study <> '{}'::jsonb and a.merged_into_id is null
         and i.status not in ('cancelled', 'no_show')
       order by (i.id::text = ${wanted}::text) desc nulls last, (i.scheduled_at >= now() - interval '2 hours') desc, abs(extract(epoch from i.scheduled_at - now()))
       limit 1`,
  );
  const i = rows.ok ? rows.data[0] : undefined;
  const study = parseStudy(i?.study);
  const more = study.flow.length > 0 || study.ask.length > 0 || study.close;

  return (
    <>
      <PageHeader title="Interview Study Guide" />

      {i ? (
        <section className="interview-card study-interview" aria-label="The interview">
          <p className="interview-kicker">
            {[i.round ? `Round ${i.round}` : null, i.interview_type ? TYPE[i.interview_type] ?? i.interview_type : null].filter(Boolean).join(" · ")}
          </p>
          <h2 className="interview-company">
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
          </dl>
          {i.join_url && i.status !== "completed" ? (
            <div className="interview-actions">
              <a className="btn btn-primary" href={i.join_url} target="_blank" rel="noopener noreferrer">
                Join the call
              </a>
            </div>
          ) : null}
        </section>
      ) : null}

      {!rows.ok ? (
        <DbError what="the study guide" />
      ) : i && (study.questions.length > 0 || study.terms.length > 0) ? (
        <Section title="Practice">
          <StudyGuide key={i.id} interviewId={i.id} study={study} />
        </Section>
      ) : (
        <Empty>No study guide yet. When you have an interview, ask your agent to make one.</Empty>
      )}

      {i && more ? (
        <details className="more">
          <summary>How the terms connect, and what to ask</summary>
          <div className="card study-more">
            {study.flow.length > 0 ? (
              <ol className="timeline study-flow">
                {study.flow.map((s) => (
                  <li key={s.term}>
                    <strong>{s.term}</strong>
                    <p>{s.does}</p>
                    {s.note ? <p className="muted">{s.note}</p> : null}
                  </li>
                ))}
              </ol>
            ) : null}
            {study.ask.length > 0 ? (
              <>
                <h3>Ask them</h3>
                <ol className="study-ask">
                  {study.ask.map((q) => (
                    <li key={q}>{q}</li>
                  ))}
                </ol>
              </>
            ) : null}
            {study.close ? (
              <p>
                <strong>Close:</strong> “{study.close}”
              </p>
            ) : null}
          </div>
        </details>
      ) : null}
    </>
  );
}
