import Link from "next/link";
import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { Bar, DbError, Empty, Section } from "@/components/ui";
import { getMe } from "@/lib/me";
import { rate, type Period } from "./insights";

// Why rejections happen. Rows come from career.rejection_reviews: each rejection email was read
// (wording) and each posting compared with what was sent (primary factor). Loaded by
// scripts/load_rejection_reviews.py. The email's stated reason is not trusted on its own.

export const FACTORS: Record<string, { label: string; fix: string }> = {
  years_or_level_gap: { label: "Asked for more years than the resume shows", fix: "Skip when the gap is several years; otherwise put scope and ownership first" },
  knockout_question: { label: "Failed a screening question", fix: "Read the form's yes/no questions before applying" },
  skills_keyword_gap: { label: "Missing a required skill or tool", fix: "Name the tool if it is true; otherwise skip" },
  title_function_mismatch: { label: "A different kind of role", fix: "Skip, or send a resume written for that role" },
  domain_mismatch: { label: "Wanted another industry", fix: "Lead with your closest work in that industry" },
  portfolio_stage: { label: "Rejected after a look at your work", fix: "Improve the first thing your portfolio or samples show" },
  location_or_onsite: { label: "Location or onsite", fix: "Skip" },
  salary_answer: { label: "Salary answer", fix: "Answer inside the posted range" },
  unclear: { label: "Unclear", fix: "" },
};
const WORDING: Record<string, string> = {
  qualifications_mismatch: "“Experience more closely aligns”",
  reviewed_everything: "“After careful review, moving on”",
  generic_other_candidates: "“Other candidates” form letter",
  high_volume: "“Many qualified applicants”",
  role_closed_or_filled: "Role closed or filled",
  location_or_eligibility: "Location or eligibility",
  experience_level: "Experience level named",
  other: "Other",
};

type Row = {
  id: string;
  company: string;
  role: string | null;
  hours: number | null;
  factor: string | null;
  wording: string;
  quote: string | null;
  mentions: string[];
  years_required: number | null;
  evidence: string | null;
  reframe: string | null;
};

export async function RejectionReasons({ period }: { period: Period }) {
  const sql = reader();
  const since =
    period === "all"
      ? sql`true`
      : period === "14d"
        ? sql`coalesce(a.applied_at, a.first_seen_at) >= now() - interval '14 days'`
        : sql`coalesce(a.applied_at, a.first_seen_at) >= date_trunc('month', now() at time zone career.tz()) at time zone career.tz()`;

  const res = await safe(
    "rejection reviews",
    sql<Row[]>`
      select a.id::text as id, c.name as company, a.role_title as role,
             round(coalesce(r.hours_to_reject, extract(epoch from r.received_at - a.applied_at) / 3600)::numeric, 1)::float as hours,
             r.primary_factor as factor, r.wording_category as wording, r.quote, r.mentions,
             r.years_required, r.evidence, r.reframe
      from career.rejection_reviews r
      join career.applications a on a.id = r.application_id
      join career.companies c on c.id = a.company_id
      where ${since}
      order by coalesce(r.received_at, a.status_at) desc nulls last`,
  );
  if (!res.ok) return <Section title="What the rejections show"><DbError what="rejection reviews" /></Section>;
  const rows = res.data;
  const me = await getMe();
  if (rows.length === 0)
    return (
      <Section title="What the rejections show">
        <Empty>No reviewed rejections in this period.</Empty>
      </Section>
    );

  const n = rows.length;
  const count = (f: (r: Row) => boolean) => rows.filter(f).length;
  const byFactor = tally(rows.map((r) => r.factor ?? "unclear"));
  const byWording = tally(rows.map((r) => r.wording));
  const fast = rows.filter((r) => r.hours !== null && r.hours < 24);
  const fastScreened = count((r) => r.hours !== null && r.hours < 24 && ["years_or_level_gap", "knockout_question", "location_or_onsite"].includes(r.factor ?? ""));
  const years = count((r) => r.factor === "years_or_level_gap");
  const knock = count((r) => r.factor === "knockout_question");
  const fixable = count((r) => ["skills_keyword_gap", "domain_mismatch", "portfolio_stage"].includes(r.factor ?? ""));
  const askedMore = count((r) => (r.years_required ?? 0) > (me.years ?? 0));
  const withYears = count((r) => r.years_required !== null);
  const portfolio = count((r) => r.mentions.includes("portfolio"));
  const vague = count((r) => ["qualifications_mismatch", "reviewed_everything", "generic_other_candidates"].includes(r.wording));
  const maxF = Math.max(...byFactor.map(([, v]) => v));
  const maxW = Math.max(...byWording.map(([, v]) => v));

  const findings: { head: string; body: string }[] = [];
  if (years + knock > 0)
    findings.push({
      head: `${rate(years + knock, n)} were screened out on eligibility: years asked (${years}) or a screening question (${knock}).`,
      body:
        withYears > 0 && me.years != null
          ? `${askedMore} of the ${withYears} postings that state a number ask for more than the ${me.years} years in your settings. A filter or a recruiter's first pass stops these before anyone looks at your work.`
          : "A filter or a recruiter's first pass stops these before anyone looks at your work.",
    });
  if (fast.length > 0)
    findings.push({
      head: `${rate(fast.length, n)} came back within 24 hours; ${fastScreened} of those were a years, screening-question or location gap.`,
      body: "That speed points to a screen on the form answers and resume, not a judgment of the work.",
    });
  findings.push({
    head: `No rejection email mentions the portfolio${portfolio ? ` except ${portfolio}` : ""}; ${rate(vague, n)} use stock wording.`,
    body: "“More closely aligns” and “after careful review” are templates sent the same way whatever the reason, so the reason above is read from the posting instead.",
  });
  if (fixable > 0)
    findings.push({
      head: `${rate(fixable, n)} were fixable by framing: a named tool, a closer example, or a better first impression.`,
      body: "These are the cases where a tailored resume or case study could have changed the outcome.",
    });

  return (
    <>
      <Section title="What the rejections show" aside={`${n} rejections read · reason taken from the posting, not the email`}>
        <ol className="insights">
          {findings.map((f) => (
            <li key={f.head}>
              <strong>{f.head}</strong>
              <span>{f.body}</span>
            </li>
          ))}
        </ol>
      </Section>

      <Section title="Main reason, from the posting" aside="posting compared with the resume and form answers sent">
        <div className="table-wrap stack">
        <table>
          <thead>
            <tr>
              <th>Reason</th>
              <th className="num">Rejections</th>
              <th aria-hidden="true"></th>
              <th>What to do</th>
            </tr>
          </thead>
          <tbody>
            {byFactor.map(([k, v]) => (
              <tr key={k}>
                <td>{FACTORS[k]?.label ?? k}</td>
                <td className="num">{v}</td>
                <td><Bar value={v} max={maxF} /></td>
                <td className="small">{FACTORS[k]?.fix ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </Section>

      <Section title="What the email said" aside="wording of the rejection email">
        <div className="table-wrap stack">
        <table>
          <thead>
            <tr>
              <th>Wording</th>
              <th className="num">Emails</th>
              <th aria-hidden="true"></th>
            </tr>
          </thead>
          <tbody>
            {byWording.map(([k, v]) => (
              <tr key={k}>
                <td>{WORDING[k] ?? k}</td>
                <td className="num">{v}</td>
                <td><Bar value={v} max={maxW} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </Section>

      <Section title="Each rejection" aside={`${n} in this period`}>
        <div className="table-wrap stack">
        <table>
          <thead>
            <tr>
              <th>Company and role</th>
              <th className="num">Hours</th>
              <th>Main reason</th>
              <th>Evidence and fix</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link href={`/applications/${r.id}`}>{r.company}</Link>
                  <div className="small">{r.role ?? "Role not named"}</div>
                </td>
                <td className="num">{r.hours === null ? "—" : r.hours < 48 ? r.hours : `${Math.round(r.hours / 24)}d`}</td>
                <td>{FACTORS[r.factor ?? "unclear"]?.label ?? r.factor}</td>
                <td>
                  <details className="letter">
                    <summary>{r.quote ? `“${trim(r.quote, 70)}”` : WORDING[r.wording] ?? r.wording}</summary>
                    {r.evidence ? <p className="small">{r.evidence}</p> : null}
                    {r.reframe ? <p className="small"><strong>Fix:</strong> {r.reframe}</p> : null}
                  </details>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </Section>
    </>
  );
}

function tally(keys: string[]): [string, number][] {
  const m = new Map<string, number>();
  for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

function trim(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max - 1).trimEnd() + "…";
}
