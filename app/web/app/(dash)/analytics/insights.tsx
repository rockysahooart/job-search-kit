import Link from "next/link";
import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { DbError, Empty, Section } from "@/components/ui";

// Key insights for the analytics page. Every number is computed live in SQL from the tracker;
// the sentences only arrange those numbers.

export const PERIODS = { month: "This month", "14d": "Last 14 days", all: "All time" } as const;
export type Period = keyof typeof PERIODS;

const HEARD = ["rejected", "recruiter_screen", "interviewing", "assessment", "offer"];
const POSITIVE = ["recruiter_screen", "interviewing", "assessment", "offer"];

// Title rules (case-insensitive, Postgres regex). Passed as parameters so no escaping is needed.
const RE_PRINCIPAL_ASSOC = "principal associate";
const RE_LEAD = "\\m(staff|principal|lead|head|director|manager)\\M";
const RE_SENIOR = "\\m(senior|sr)\\M|\\miii\\M";
const RE_JUNIOR = "\\m(junior|jr|associate|entry)\\M|\\mi(\\s*$|\\s*[,(–-])";

const LEVELS: Record<string, string> = { junior: "Junior / associate", mid: "Mid", senior: "Senior", lead: "Lead and above" };
const TYPES: Record<string, string> = {
  target: "Roles you want",
  other: "Other roles",
};

type Summary = { n: number; heard: number; pos: number; rej: number; offers: number; waiting: number; waiting7: number; recent7: number };
type Group = { key: string; n: number; pos: number; rej: number };
type RejTimes = { hours: number[]; median_days: number | null };
type Day = { day: string; n: number; heard: number };
type Repeat = { company: string; n: number; pos: number; rej: number };
type Positive = { id: string; company: string; role: string | null; lvl: string; typ: string; source: string | null; days: number | null };
type Coverage = { n: number; resume: number; posted: number; salary: number; source: number; location: number; letter: number };

// A rate as text: "x of n" when n is small, else "x of n (p%)".
export function rate(x: number, n: number): string {
  if (n < 20) return `${x} of ${n}`;
  return `${x} of ${n} (${Math.round((x / n) * 100)}%)`;
}

export async function Insights({ period }: { period: Period }) {
  const sql = reader();
  const since =
    period === "all"
      ? sql`true`
      : period === "14d"
        ? sql`coalesce(a.applied_at, a.first_seen_at) >= now() - interval '14 days'`
        : sql`coalesce(a.applied_at, a.first_seen_at) >= date_trunc('month', now() at time zone career.tz()) at time zone career.tz()`;

  // Submitted applications in the period, classified. "Submitted" = status not researching or started.
  const sub = sql`
    with base as (
      select a.id, c.name as company, a.role_title as role, coalesce(a.applied_at, a.first_seen_at) as applied,
             a.applied_at, s.code as source, a.location, a.salary_range, a.resume_version_id, a.cover_letter,
             jp.posted_at, lower(coalesce(a.role_title, '')) as t
        from career.applications a
        join career.companies c on c.id = a.company_id
        left join career.application_sources s on s.id = a.source_id
        left join career.job_postings jp on jp.id = a.job_posting_id
       where a.status::text not in ('researching', 'started') and ${since}
    ), sub as (
      select b.*,
        case when b.t ~ ${RE_PRINCIPAL_ASSOC} then 'mid'
             when b.t ~ ${RE_LEAD} then 'lead'
             when b.t ~ ${RE_SENIOR} then 'senior'
             when b.t ~ ${RE_JUNIOR} then 'junior'
             else 'mid' end as lvl,
        career.role_family(b.role) as typ,
        (select min(e.occurred_at) from career.application_events e
          where e.application_id = b.id and e.to_status::text = any(${HEARD}::text[])) as heard_at,
        (select min(e.occurred_at) from career.application_events e
          where e.application_id = b.id and e.to_status::text = any(${POSITIVE}::text[])) as pos_at,
        (select min(e.occurred_at) from career.application_events e
          where e.application_id = b.id and e.to_status::text = 'rejected') as rej_at,
        exists (select 1 from career.application_events e
                 where e.application_id = b.id and e.to_status::text = 'offer') as offer
      from base b
    )`;

  const [summary, levels, types, rej, days, repeats, positives, coverage, due] = await Promise.all([
    safe(
      "insight summary",
      sql<Summary[]>`${sub}
        select count(*)::int as n, count(heard_at)::int as heard, count(pos_at)::int as pos, count(rej_at)::int as rej,
               count(*) filter (where offer)::int as offers,
               count(*) filter (where heard_at is null)::int as waiting,
               count(*) filter (where heard_at is null and applied > now() - interval '7 days')::int as waiting7,
               count(*) filter (where applied > now() - interval '7 days')::int as recent7
          from sub`,
    ),
    safe("outcomes by level", sql<Group[]>`${sub}
        select lvl as key, count(*)::int as n, count(pos_at)::int as pos, count(rej_at)::int as rej from sub group by 1`),
    safe("outcomes by role type", sql<Group[]>`${sub}
        select typ as key, count(*)::int as n, count(pos_at)::int as pos, count(rej_at)::int as rej from sub group by 1`),
    safe(
      "time to rejection",
      sql<RejTimes[]>`${sub}
        select coalesce(array_agg(extract(epoch from rej_at - applied_at) / 3600.0 order by rej_at - applied_at), '{}')::float8[] as hours,
               (percentile_cont(0.5) within group (order by extract(epoch from rej_at - applied_at) / 86400.0))::float8 as median_days
          from sub where rej_at is not null and applied_at is not null and rej_at >= applied_at`,
    ),
    safe(
      "applications per day",
      period === "all"
        ? sql<Day[]>`${sub}
            select to_char(date_trunc('week', applied at time zone career.tz()), 'YYYY-MM-DD') as day,
                   count(*)::int as n, count(heard_at)::int as heard from sub group by 1 order by 1`
        : sql<Day[]>`${sub}
            select to_char((applied at time zone career.tz())::date, 'YYYY-MM-DD') as day,
                   count(*)::int as n, count(heard_at)::int as heard from sub group by 1 order by 1`,
    ),
    safe(
      "repeat companies",
      sql<Repeat[]>`${sub}
        select company, count(*)::int as n, count(pos_at)::int as pos, count(rej_at)::int as rej
          from sub group by company having count(*) > 1 order by count(*) desc, company`,
    ),
    safe(
      "positive replies",
      sql<Positive[]>`${sub}
        select id::text, company, role, lvl, typ, source,
               round((extract(epoch from pos_at - applied) / 86400.0)::numeric, 1)::float8 as days
          from sub where pos_at is not null order by pos_at desc`,
    ),
    safe(
      "data coverage",
      sql<Coverage[]>`${sub}
        select count(*)::int as n, count(resume_version_id)::int as resume, count(posted_at)::int as posted,
               count(salary_range)::int as salary, count(source)::int as source, count(location)::int as location,
               count(cover_letter)::int as letter
          from sub`,
    ),
    // All time: submitted 30+ days ago and never heard back, still open.
    safe(
      "follow-ups due",
      sql<{ n: number }[]>`
        select count(*)::int as n
          from career.applications a
         where a.status::text in ('applied')
           and coalesce(a.applied_at, a.first_seen_at) < now() - interval '30 days'
           and not exists (select 1 from career.application_events e
                            where e.application_id = a.id and e.to_status::text = any(${HEARD}::text[]))`,
    ),
  ]);

  if (!summary.ok) return <DbError what="key insights" />;
  const s = summary.data[0];
  if (!s || s.n === 0) return <Empty>No submitted applications in this period.</Empty>;

  const lv = levels.ok ? levels.data : [];
  const ty = types.ok ? types.data : [];
  const senior = lv.find((g) => g.key === "senior");
  const product = ty.find((g) => g.key === "target");
  const rt = rej.ok ? rej.data[0] : undefined;
  const hours = rt?.hours ?? [];
  const dayRows = days.ok ? days.data : [];
  const peak = dayRows.reduce<Day | undefined>((m, d) => (!m || d.n > m.n ? d : m), undefined);
  const rep = repeats.ok ? repeats.data : [];
  const repApps = rep.reduce((t, r) => t + r.n, 0);
  const repPos = rep.reduce((t, r) => t + r.pos, 0);
  const repRej = rep.reduce((t, r) => t + r.rej, 0);
  const cov = coverage.ok ? coverage.data[0] : undefined;

  // Generated statements: each one is only shown when its data exists.
  const insights: { head: string; body: string }[] = [];
  insights.push({
    head: `${s.pos} positive ${s.pos === 1 ? "reply" : "replies"} so far, and ${rate(s.waiting, s.n)} applications are still in play.`,
    body: `${s.heard} heard back: ${s.pos} positive and ${s.rej} rejected. ${s.recent7 === s.n ? `All ${s.n} were` : `${s.recent7} of the ${s.n} were`} sent in the last 7 days, so most answers have not had time to arrive.`,
  });
  if (senior && senior.n > 0 && s.rej > 0) {
    insights.push({
      head: `Senior titles account for ${senior.rej} of ${s.rej} rejections but only ${rate(senior.n, s.n)} applications.`,
      body: `Senior: ${rate(senior.rej, senior.n)} rejected, ${senior.pos} positive.`,
    });
  }
  if (product && product.n > 0) {
    insights.push({
      head:
        product.pos === 0
          ? `No application for a role you want has a positive reply yet (0 of ${product.n}).`
          : `Roles you want have ${rate(product.pos, product.n)} positive replies.`,
      body: `${product.rej} of the ${product.n} were rejected. Positive replies overall: ${s.pos}, too few to compare role types with confidence.`,
    });
  }
  if (rt && hours.length > 0 && rt.median_days != null) {
    const fast = hours.filter((h) => h < 12).length;
    insights.push({
      head: `Rejections arrive a median of ${rt.median_days.toFixed(1)} days after applying (n=${hours.length}).`,
      body: `${fast} of ${hours.length} came within 12 hours; the fastest in ${hours[0].toFixed(1)} hours. Fast rejections usually come from a screen on the resume or form answers.`,
    });
  }
  if (peak && dayRows.length > 1) {
    insights.push({
      head: `${rate(peak.n, s.n)} applications went out ${period === "all" ? "in the week of" : "on"} ${fmtDay(peak.day)}.`,
      body: `Applications came in ${dayRows.length} ${period === "all" ? "weeks" : "days"}; replies will arrive in a burst too.`,
    });
  }
  if (rep.length > 0) {
    insights.push({
      head: `${repApps} applications went to ${rep.length} companies that got 2 or more.`,
      body: `${repPos} positive and ${repRej} rejected among them.`,
    });
  }
  if (cov && cov.n > 0) {
    insights.push({
      head: `The resume used is recorded on ${rate(cov.resume, cov.n)} applications.`,
      body: `Posting date on ${cov.posted}, salary on ${cov.salary}. Until these are recorded, the page can't say which resume or which postings get replies.`,
    });
  }

  return (
    <>
      <Section title="Key insights" aside={`${PERIODS[period]} · ${s.n} submitted`}>
        <ol className="insights">
          {insights.map((i) => (
            <li key={i.head}>
              <strong>{i.head}</strong>
              <span>{i.body}</span>
            </li>
          ))}
        </ol>
      </Section>

      <Section title="Where the positive replies came from" aside={`n = ${s.pos}`}>
        {!positives.ok ? (
          <DbError what="positive replies" />
        ) : positives.data.length === 0 ? (
          <Empty>No positive replies in this period yet.</Empty>
        ) : (
          <div className="table-wrap stack">
            <table>
              <thead>
                <tr>
                  <th>Company / role</th>
                  <th>Level</th>
                  <th>Role type</th>
                  <th>Source</th>
                  <th className="num">Days to reply</th>
                </tr>
              </thead>
              <tbody>
                {positives.data.map((p) => (
                  <tr key={p.id}>
                    <td data-label="Company / role">
                      <Link href={`/applications/${p.id}`}>{p.company}</Link>
                      {p.role && <div className="small">{p.role}</div>}
                    </td>
                    <td data-label="Level">{LEVELS[p.lvl] ?? p.lvl}</td>
                    <td data-label="Role type">{TYPES[p.typ] ?? p.typ}</td>
                    <td data-label="Source">{p.source ?? "Not recorded"}</td>
                    <td data-label="Days to reply" className="num">{p.days ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Funnel" aside={`n = ${s.n} submitted`}>
        <div className="funnel">
          <FunnelStep label="Submitted" value={s.n} of={s.n} />
          <FunnelStep label="Heard back" value={s.heard} of={s.n} />
          <FunnelStep label="Positive reply" value={s.pos} of={s.n} hint="screen, assessment or interview" />
          <FunnelStep label="Offer" value={s.offers} of={s.n} />
          <FunnelStep label="Still in play" value={s.waiting} of={s.n} hint={`${s.waiting7} of them under 7 days old`} />
        </div>
        <p className="small context">
          For context: published tracker data puts interviews at about 3–6% of applications, the median first reply at
          5–7 days, and no reply at all at 50–75% (Huntr, SmartRecruiters, Scoutify; vendor samples).
        </p>
      </Section>

      <Section title="Outcomes by level" aside="level read from the job title">
        {levels.ok ? <Stacked groups={order(lv, Object.keys(LEVELS))} labels={LEVELS} /> : <DbError what="outcomes by level" />}
      </Section>

      <Section title="Outcomes by role type" aside="role type read from the job title">
        {types.ok ? <Stacked groups={order(ty, Object.keys(TYPES))} labels={TYPES} /> : <DbError what="outcomes by role type" />}
      </Section>

      <Section title="Time to rejection" aside={`n = ${hours.length} rejections with a known applied time`}>
        {!rej.ok ? <DbError what="time to rejection" /> : hours.length === 0 ? <Empty>No rejections in this period.</Empty> : <Strip hours={hours} medianDays={rt?.median_days ?? null} />}
      </Section>

      <Section title={period === "all" ? "Applications per week" : "Applications per day"} aside="white = submitted, black = heard back">
        {!days.ok ? <DbError what="applications per day" /> : <Columns rows={dayRows} weekly={period === "all"} />}
      </Section>

      <Section title="Repeat companies" aside={`${rep.length} companies with 2 or more applications`}>
        {!repeats.ok ? (
          <DbError what="repeat companies" />
        ) : rep.length === 0 ? (
          <Empty>No company got more than one application in this period.</Empty>
        ) : (
          <div className="table-wrap stack">
            <table>
              <thead>
                <tr>
                  <th>Company</th>
                  <th className="num">Applications</th>
                  <th className="num">Positive</th>
                  <th className="num">Rejected</th>
                </tr>
              </thead>
              <tbody>
                {rep.map((r) => (
                  <tr key={r.company}>
                    <td data-label="Company">
                      <Link href={`/applications?q=${encodeURIComponent(r.company)}`}>{r.company}</Link>
                    </td>
                    <td data-label="Applications" className="num">{r.n}</td>
                    <td data-label="Positive" className="num">{r.pos}</td>
                    <td data-label="Rejected" className="num">{r.rej}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>


      <Section title="Data coverage" aside={`share of ${cov?.n ?? 0} submitted applications`}>
        {!cov ? (
          <DbError what="data coverage" />
        ) : (
          <div className="table-wrap stack">
            <table>
              <thead>
                <tr>
                  <th>Field</th>
                  <th className="num">Recorded</th>
                  <th>What it would unlock</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ["Resume used", cov.resume, "Compare which resume gets replies"],
                    ["Posting date", cov.posted, "See whether fresh postings reply more"],
                    ["Salary", cov.salary, "Check replies against pay level"],
                    ["Source", cov.source, "Compare job boards and applicant systems"],
                    ["Location", cov.location, "Compare remote, hybrid and on-site"],
                    ["Cover letter", cov.letter, "See whether a letter changes the reply rate"],
                  ] as const
                ).map(([f, v, why]) => (
                  <tr key={f}>
                    <td data-label="Field">{f}</td>
                    <td data-label="Recorded" className="num nowrap">{rate(v, cov.n)}</td>
                    <td data-label="What it would unlock">{why}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Follow-ups due" aside="all time">
        {!due.ok ? (
          <DbError what="follow-ups due" />
        ) : (
          <p>
            <strong className="big-number">{due.data[0]?.n ?? 0}</strong> submitted applications are more than 30 days old with
            no answer and could be closed as No response.{" "}
            <Link href="/applications?status=applied&sort=oldest">See them, oldest first</Link>
          </p>
        )}
      </Section>
    </>
  );
}

function fmtDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(Date.UTC(y, m - 1, d));
}

function order(groups: Group[], keys: string[]): Group[] {
  return keys.map((k) => groups.find((g) => g.key === k)).filter((g): g is Group => !!g && g.n > 0);
}

function FunnelStep({ label, value, of, hint }: { label: string; value: number; of: number; hint?: string }) {
  return (
    <div className="funnel-step">
      <div className="funnel-label">{label}</div>
      <div className="funnel-value">{value}</div>
      <div className="small">{label === "Submitted" ? `n = ${of}` : rate(value, of)}</div>
      {hint && <div className="small">{hint}</div>}
    </div>
  );
}

function Stacked({ groups, labels }: { groups: Group[]; labels: Record<string, string> }) {
  if (groups.length === 0) return <Empty>No data in this period.</Empty>;
  return (
    <>
      <div className="legend small" aria-hidden="true">
        <span><i className="seg seg-pos" /> Positive</span>
        <span><i className="seg seg-rej" /> Rejected</span>
        <span><i className="seg seg-wait" /> Waiting</span>
      </div>
      <ul className="stacked">
        {groups.map((g) => {
          const waiting = g.n - g.pos - g.rej;
          const pct = (v: number) => `${(v / g.n) * 100}%`;
          return (
            <li key={g.key}>
              <div className="stacked-head">
                <strong>{labels[g.key] ?? g.key}</strong>
                <span className="small">
                  n = {g.n} · {g.pos} positive · {rate(g.rej, g.n)} rejected · {waiting} waiting
                </span>
              </div>
              <div className="stacked-bar" role="img" aria-label={`${labels[g.key]}: ${g.pos} positive, ${g.rej} rejected, ${waiting} waiting, of ${g.n}`}>
                {g.pos > 0 && <span className="seg seg-pos" style={{ width: pct(g.pos) }} />}
                {g.rej > 0 && <span className="seg seg-rej" style={{ width: pct(g.rej) }} />}
                {waiting > 0 && <span className="seg seg-wait" style={{ width: pct(waiting) }} />}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Strip({ hours, medianDays }: { hours: number[]; medianDays: number | null }) {
  const W = 640;
  const H = 96;
  const pad = 24;
  const maxDays = Math.max(1, Math.ceil(Math.max(...hours) / 24));
  const x = (h: number) => pad + ((h / 24) / maxDays) * (W - pad * 2);
  const ticks = Array.from({ length: maxDays + 1 }, (_, i) => i).filter((i) => maxDays <= 14 || i % Math.ceil(maxDays / 14) === 0);
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Rejections by days after applying; median ${medianDays?.toFixed(1)} days, n = ${hours.length}`}>
        <line x1={pad} x2={W - pad} y1={60} y2={60} stroke="#000" strokeWidth={1} />
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(t * 24)} x2={x(t * 24)} y1={60} y2={66} stroke="#000" />
            <text x={x(t * 24)} y={82} fontSize={12} textAnchor="middle" fill="#000">{t}d</text>
          </g>
        ))}
        {hours.map((h, i) => (
          <circle key={i} cx={x(h)} cy={44 - (i % 3) * 10} r={5} fill="#000" />
        ))}
        {medianDays != null && (
          <g>
            <line x1={x(medianDays * 24)} x2={x(medianDays * 24)} y1={8} y2={60} stroke="#000" strokeWidth={2} strokeDasharray="4 3" />
            <text x={x(medianDays * 24) + 6} y={14} fontSize={12} fill="#000">median {medianDays.toFixed(1)} days</text>
          </g>
        )}
      </svg>
    </figure>
  );
}

function Columns({ rows, weekly }: { rows: Day[]; weekly: boolean }) {
  if (rows.length === 0) return <Empty>No applications in this period.</Empty>;
  const max = Math.max(...rows.map((r) => r.n));
  const bw = 32;
  const gap = 10;
  const top = 22;
  const plotH = 150;
  const W = rows.length * (bw + gap) + gap;
  const H = top + plotH + 26;
  const y = (v: number) => top + plotH - (v / max) * plotH;
  return (
    <figure className="chart chart-scroll">
      <svg viewBox={`0 0 ${W} ${H}`} style={{ minWidth: Math.min(W, 900) }} role="img" aria-label={`${weekly ? "Weekly" : "Daily"} applications; peak ${max}`}>
        <line x1={0} x2={W} y1={top + plotH} y2={top + plotH} stroke="#000" />
        {rows.map((r, i) => {
          const x0 = gap + i * (bw + gap);
          return (
            <g key={r.day}>
              <rect x={x0} y={y(r.n)} width={bw} height={top + plotH - y(r.n)} fill="#fff" stroke="#000" />
              {r.heard > 0 && <rect x={x0} y={y(r.heard)} width={bw} height={top + plotH - y(r.heard)} fill="#000" />}
              <text x={x0 + bw / 2} y={y(r.n) - 6} fontSize={12} textAnchor="middle" fill="#000">{r.n}</text>
              <text x={x0 + bw / 2} y={H - 8} fontSize={11} textAnchor="middle" fill="#000">{fmtDay(r.day).replace(" ", " ")}</text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
