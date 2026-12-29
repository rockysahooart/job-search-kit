import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { fmtMonth, num } from "@/lib/format";
import Link from "next/link";
import { Bar, DbError, Empty, PageHeader, Section, Stat } from "@/components/ui";
import { Insights, PERIODS, type Period } from "./insights";
import { RejectionReasons } from "./rejections";
import { LatestRejections, WhyRejected } from "./why";
import { PostingAge } from "./posting-age";

export const dynamic = "force-dynamic";
export const metadata = { title: "Analytics" };

type Strategy = {
  strategy_family: string | null;
  strategy_name: string | null;
  iteration: string | null;
  applications: number;
  responses: number;
  interviews: number;
  rejections: number;
  offers: number;
  interview_rate_pct: string | null;
  caveat: string | null;
};
type RejMonth = { month: Date; rejections: number; applications: number };
type Activity = { month: Date; applications: number; rejected: number; reached_interview: number; offers: number };
type ResponseTime = {
  applied_known: number;
  responded: number;
  median_days: number | null;
  p25_days: number | null;
  p75_days: number | null;
};

// Below this many data points a median is shown but flagged as thin.
const THIN = 10;

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const sp = await searchParams;
  const period: Period = sp.period && sp.period in PERIODS ? (sp.period as Period) : "month";
  const sql = reader();
  const [strategy, rejections, activity, response] = await Promise.all([
    safe(
      "strategy performance",
      sql<Strategy[]>`
        select strategy_family, strategy_name, iteration, applications::int, responses::int, interviews::int,
               rejections::int, offers::int, interview_rate_pct::text, caveat
          from career.v_resume_strategy_performance`,
    ),
    safe(
      "rejections by month",
      sql<RejMonth[]>`select month, rejections::int, applications::int from career.v_rejections_by_month order by month desc limit 24`,
    ),
    safe(
      "monthly activity",
      sql<Activity[]>`
        select month, applications::int, rejected::int, reached_interview::int, offers::int
          from career.v_monthly_activity order by month desc limit 24`,
    ),
    // Response time: days from applied_at to the first employer-side event
    // after it. Excludes the application's own bookkeeping (recorded,
    // started, applied), automatic acknowledgements, and your own notes and
    // follow-ups. Computed entirely in SQL.
    safe(
      "response time",
      sql<ResponseTime[]>`
        with applied as (
          select a.id, a.applied_at from career.applications a where a.applied_at is not null
        ), first_response as (
          select ap.id, min(e.occurred_at) - ap.applied_at as delay
            from applied ap
            join career.application_events e on e.application_id = ap.id
           where e.event_type not in ('recorded', 'started', 'applied', 'acknowledged', 'note', 'follow_up_sent')
             and e.occurred_at >= ap.applied_at
           group by ap.id, ap.applied_at
        )
        select (select count(*) from applied)::int as applied_known,
               count(*)::int as responded,
               (percentile_cont(0.5) within group (order by extract(epoch from delay) / 86400.0))::float8 as median_days,
               (percentile_cont(0.25) within group (order by extract(epoch from delay) / 86400.0))::float8 as p25_days,
               (percentile_cont(0.75) within group (order by extract(epoch from delay) / 86400.0))::float8 as p75_days
          from first_response`,
    ),
  ]);

  const rt = response.ok ? response.data[0] : undefined;
  const rejMax = rejections.ok ? Math.max(0, ...rejections.data.map((r) => num(r.rejections))) : 0;
  const actMax = activity.ok ? Math.max(0, ...activity.data.map((r) => num(r.applications))) : 0;
  const strategyRows = strategy.ok ? strategy.data : [];
  const total = strategyRows.find((r) => r.strategy_family == null);
  const totalApps = total?.applications ?? 0;

  return (
    <>
      <PageHeader title="Analytics" />

      <p className="lead-line">Next actions, open roles and written feedback are on <Link href="/insights">Insights</Link>.</p>
      <PostingAge />
      <WhyRejected />
      <LatestRejections />

      <details className="more" open={period !== "month"}>
        <summary>Show more</summary>

      <nav className="periods" aria-label="Period">
        {(Object.keys(PERIODS) as Period[]).map((p) => (
          <Link key={p} href={p === "month" ? "/analytics" : `/analytics?period=${p}`} aria-current={p === period ? "page" : undefined}>
            {PERIODS[p]}
          </Link>
        ))}
      </nav>

      <Insights period={period} />

      <RejectionReasons period={period} />

      <h2 className="part-heading">Full history</h2>

      <Section title="Response time" aside="applied → first employer response">
        {!response.ok ? (
          <DbError what="response time" />
        ) : !rt || rt.responded === 0 ? (
          <Empty>
            Not enough data. {rt?.applied_known ?? 0} applications have a known applied date and none has a recorded
            response after it yet.
          </Empty>
        ) : (
          <>
            <div className="stats">
              <Stat label="Median days" value={rt.median_days == null ? "—" : rt.median_days.toFixed(1)} />
              <Stat
                label="Middle half"
                value={rt.p25_days == null || rt.p75_days == null ? "—" : `${rt.p25_days.toFixed(1)}–${rt.p75_days.toFixed(1)}`}
                hint="25th–75th percentile, days"
              />
              <Stat label="With a response" value={rt.responded} hint={`of ${rt.applied_known} with a known applied date`} />
            </div>
            {rt.responded < THIN && (
              <p className="notice notice-warn small" style={{ marginTop: 10 }}>
                Based on only {rt.responded} {rt.responded === 1 ? "application" : "applications"}. Treat as anecdotal.
              </p>
            )}
            <p className="muted small" style={{ marginTop: 8 }}>
              A response is any event after applying other than an automatic acknowledgement or your own notes and
              follow-ups. Applications with no response yet are not counted.
            </p>
          </>
        )}
      </Section>

      <Section title="Resume strategy performance">
        {!strategy.ok ? (
          <DbError what="strategy performance" />
        ) : totalApps === 0 ? (
          <Empty>
            No applications to compare yet. Once applications record which resume version was sent, this compares
            response and interview rates by strategy.
          </Empty>
        ) : (
          <div className="table-wrap stack">
            <table>
              <thead>
                <tr>
                  <th>Strategy</th>
                  <th>Iteration</th>
                  <th className="num">Apps</th>
                  <th className="num">Responses</th>
                  <th className="num">Interviews</th>
                  <th className="num">Rejections</th>
                  <th className="num">Offers</th>
                  <th className="num">Interview rate</th>
                  <th>Caveat</th>
                </tr>
              </thead>
              <tbody>
                {strategyRows.map((r, idx) => {
                  const isTotal = r.strategy_family == null;
                  const isSub = !isTotal && r.iteration == null;
                  return (
                    <tr key={idx} className={isTotal ? "total" : isSub ? "subtotal" : ""}>
                      <td data-label="Strategy">
                        {isTotal ? "All" : `${r.strategy_family} · ${r.strategy_name}`}
                      </td>
                      <td data-label="Iteration">{isTotal || isSub ? <span className="muted">all</span> : r.iteration}</td>
                      <td data-label="Apps" className="num">{r.applications}</td>
                      <td data-label="Responses" className="num">{r.responses}</td>
                      <td data-label="Interviews" className="num">{r.interviews}</td>
                      <td data-label="Rejections" className="num">{r.rejections}</td>
                      <td data-label="Offers" className="num">{r.offers}</td>
                      <td data-label="Interview rate" className="num">
                        {r.interview_rate_pct == null ? "—" : `${r.interview_rate_pct}%`}
                      </td>
                      <td data-label="Caveat">{r.caveat ? <span className="badge badge-warn">{r.caveat}</span> : ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {strategy.ok && totalApps > 0 && (
          <p className="muted small" style={{ marginTop: 8 }}>
            Applications reconstructed from Gmail have no recorded resume version and are grouped under “?”.
          </p>
        )}
      </Section>

      <div className="grid grid-2">
        <Section title="Applications by month" aside="by applied date, else first seen (your time zone)">
          {!activity.ok ? (
            <DbError what="monthly activity" />
          ) : activity.data.length === 0 ? (
            <Empty>No applications yet. Months appear as applications are synced or recorded.</Empty>
          ) : (
            <div className="table-wrap stack">
              <table>
                <thead>
                  <tr>
                    <th>Month</th>
                    <th className="num">Apps</th>
                    <th style={{ width: "35%" }}>
                      <span className="sr-only">Chart</span>
                    </th>
                    <th className="num">Interview</th>
                    <th className="num">Rejected</th>
                    <th className="num">Offers</th>
                  </tr>
                </thead>
                <tbody>
                  {activity.data.map((r) => (
                    <tr key={String(r.month)}>
                      <td data-label="Month" className="nowrap">{fmtMonth(r.month)}</td>
                      <td data-label="Apps" className="num">{r.applications}</td>
                      <td data-label="">
                        <Bar value={r.applications} max={actMax} />
                      </td>
                      <td data-label="Interview" className="num">{r.reached_interview}</td>
                      <td data-label="Rejected" className="num">{r.rejected}</td>
                      <td data-label="Offers" className="num">{r.offers}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>

        <Section title="Rejections by month" aside="month the rejection arrived">
          {!rejections.ok ? (
            <DbError what="rejections" />
          ) : rejections.data.length === 0 ? (
            <Empty>No rejections recorded. They come from rejection emails found by the Gmail sync.</Empty>
          ) : (
            <div className="table-wrap stack">
              <table>
                <thead>
                  <tr>
                    <th>Month</th>
                    <th className="num">Rejections</th>
                    <th style={{ width: "45%" }}>
                      <span className="sr-only">Chart</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rejections.data.map((r) => (
                    <tr key={String(r.month)}>
                      <td data-label="Month" className="nowrap">{fmtMonth(r.month)}</td>
                      <td data-label="Rejections" className="num">{r.rejections}</td>
                      <td data-label="">
                        <Bar value={r.rejections} max={rejMax} tone="bad" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      </div>
      </details>
    </>
  );
}
