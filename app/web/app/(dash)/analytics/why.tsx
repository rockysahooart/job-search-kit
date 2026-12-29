import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import Link from "next/link";
import { DbError, Empty, Section, Stat } from "@/components/ui";
import { LEVEL_LABEL, LEVEL_SQL, type Level } from "@/lib/roleSql";
import { TZ } from "@/lib/tz";
import { FACTORS } from "./rejections";

type Tiles = { five: number; with_years: number; med_h: number | null; human: number; n: number };

const ORDER = ["senior target", "mid target", "junior target", "other"];

function rate(k: number, n: number) {
  if (n === 0) return "—";
  return n < 20 ? `${k} of ${n}` : `${k} of ${n} (${Math.round((k / n) * 100)}%)`;
}

// What rejections are teaching: rates by level and role type for applications old enough
// to have an answer (applied 4+ days ago), plus three facts from the rejection reviews.
export async function WhyRejected() {
  const sql = reader();
  const [rows, tiles] = await Promise.all([
    safe(
      "rejection rates",
      sql.unsafe<Level[]>(LEVEL_SQL),
    ),
    safe(
      "rejection review facts",
      sql<Tiles[]>`
        select count(*) filter (where years_required >= 5)::int as five,
               count(*) filter (where years_required is not null)::int as with_years,
               round(percentile_cont(0.5) within group (order by hours_to_reject))::int as med_h,
               count(*) filter (where human_signed)::int as human,
               count(*)::int as n
          from career.rejection_reviews`,
    ),
  ]);
  const t = tiles.ok ? tiles.data[0] : undefined;
  const data = rows.ok ? [...rows.data].sort((a, b) => ORDER.indexOf(a.grp) - ORDER.indexOf(b.grp)) : [];
  const total = data.reduce((s, r) => s + r.n, 0);

  return (
    <Section title="What rejections are teaching" aside={rows.ok ? `${total} applications sent 4+ days ago` : undefined}>
      {!rows.ok ? (
        <DbError what="rejection rates" />
      ) : data.length === 0 ? (
        <Empty>Nothing to compare yet. Results appear once applications are at least four days old.</Empty>
      ) : (
        <div className="table-wrap stack">
          <table>
            <thead>
              <tr>
                <th>Group</th>
                <th className="num">Applications</th>
                <th className="num">Rejected</th>
                <th className="num">Interview or test</th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.grp}>
                  <td data-label="Group">{LEVEL_LABEL[r.grp] ?? r.grp}</td>
                  <td data-label="Applications" className="num">{r.n}</td>
                  <td data-label="Rejected" className="num">{rate(r.rejected, r.n)}</td>
                  <td data-label="Interview or test" className="num">{r.positive}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!tiles.ok ? (
        <DbError what="rejection review facts" />
      ) : (
        t && t.n > 0 && (
          <div className="stats stats-lead why-tiles">
            <Stat tone="red" label="Posting asked for 5+ years" value={`${t.five} of ${t.with_years}`} hint="reviewed rejections where the years were found" />
            <Stat tone="orange" label="Median time to rejection" value={t.med_h == null ? "—" : `${t.med_h} hours`} hint={`across ${t.n} reviewed rejections`} />
            <Stat tone="orange" label="Signed by a person" value={`${t.human} of ${t.n}`} hint="the rest are automated" />
          </div>
        )
      )}
      <WhatToChange />
    </Section>
  );
}

type Recent = {
  id: string;
  company: string;
  role: string | null;
  rejected_at: string | null;
  applied_at: string | null;
  factor: string | null;
  years_required: number | null;
  hours_to_reject: number | null;
};
const FACTOR: Record<string, string> = {
  years_or_level_gap: "Asked for more years or a higher level",
  title_function_mismatch: "Role type did not match the resume",
  knockout_question: "Failed a screening question",
  domain_mismatch: "Different industry",
  skills_keyword_gap: "Missing skills the posting named",
  portfolio_stage: "Turned down after the portfolio",
  unclear: "Not clear from the posting",
};

// The 10 most recent rejections, with what the posting review found (not the email's stated reason).
export async function LatestRejections() {
  const res = await safe(
    "latest rejections",
    reader()<Recent[]>`
      select v.application_id::text as id, v.company, v.role, v.last_status_at as rejected_at, v.applied_at,
             r.primary_factor as factor, r.years_required::int as years_required, r.hours_to_reject::int as hours_to_reject
        from career.v_applications v
        join career.applications x on x.id = v.application_id
        left join career.rejection_reviews r on r.application_id = v.application_id
       where x.merged_into_id is null and v.effective_status = 'rejected'
       order by v.last_status_at desc nulls last
       limit 10`,
  );
  return (
    <Section title="Latest rejections" aside="newest first; the reason is judged from the posting, not the email">
      <span id="rejections" />
      {!res.ok ? (
        <DbError what="latest rejections" />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Company</th>
                <th>Role</th>
                <th>Rejected</th>
                <th>Likely reason</th>
              </tr>
            </thead>
            <tbody>
              {res.data.length === 0 ? (
                <tr>
                  <td colSpan={4}>No rejections recorded.</td>
                </tr>
              ) : null}
              {res.data.map((r) => (
                <tr key={r.id}>
                  <td data-label="Company"><Link href={`/applications/${r.id}`}>{r.company}</Link></td>
                  <td data-label="Role">{r.role ?? "Role unknown"}</td>
                  <td data-label="Rejected">
                    {r.rejected_at ? new Date(r.rejected_at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: TZ }) : "Date unknown"}
                    {r.hours_to_reject != null ? <div className="small muted">{r.hours_to_reject < 48 ? `${r.hours_to_reject} hours after applying` : `${Math.round(r.hours_to_reject / 24)} days after applying`}</div> : null}
                  </td>
                  <td data-label="Likely reason">
                    {r.factor ? FACTOR[r.factor] ?? r.factor : "Not reviewed yet"}
                    {r.years_required ? <div className="small muted">Posting asked for {r.years_required}+ years</div> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

// The commonest reasons found in this user's rejections, each with its fix, then open written feedback.
async function WhatToChange() {
  const sql = reader();
  const [factors, feedback] = await Promise.all([
    safe(
      "rejection factors",
      sql<{ factor: string; n: number }[]>`
        select primary_factor as factor, count(*)::int as n from career.rejection_reviews
         where primary_factor is not null and primary_factor <> 'unclear' group by 1 order by n desc, 1 limit 3`,
    ),
    safe(
      "open feedback",
      sql<{ change_text: string }[]>`
        select change_text from career.feedback_items
         where kind = 'critique' and change_status <> 'addressed' and change_text is not null
         group by change_text order by count(*) desc, 1 limit 2`,
    ),
  ]);
  const items = [
    ...(factors.ok ? factors.data : []).flatMap((f) => (FACTORS[f.factor]?.fix ? [`${FACTORS[f.factor].label} (${f.n}): ${FACTORS[f.factor].fix.toLowerCase()}.`] : [])),
    ...(feedback.ok ? feedback.data : []).map((f) => `From written feedback: ${f.change_text}.`),
  ];
  if (items.length === 0) return null;
  return (
    <>
      <h3 className="why-head">What to change</h3>
      <ul className="why-list">
        {items.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </>
  );
}
