import Link from "next/link";
import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { fmtDate, humanize } from "@/lib/format";
import { getHeadline, headlineHint } from "@/lib/headline";
import { DbError, Empty, LeadFigure, PageHeader, Stat, StatusBadge } from "@/components/ui";
import { FilterForm } from "@/components/FilterForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Applications" };

const STATUSES = [
  "researching",
  "started",
  "applied",
  "recruiter_screen",
  "assessment",
  "interviewing",
  "offer",
  "accepted",
  "rejected",
  "withdrawn",
  "no_response",
] as const;

// Time windows for the "Applied" filter. Keys are the URL values.
const PERIODS = {
  "24h": { label: "Past 24 hours", interval: "24 hours" },
  "7d": { label: "Past week", interval: "7 days" },
  "10d": { label: "Past 10 days", interval: "10 days" },
  "30d": { label: "Past month", interval: "1 month" },
  "1y": { label: "Past year", interval: "1 year" },
} as const;
type Period = keyof typeof PERIODS;

const ORIGINS = { gmail: "Gmail sync", manual: "Recorded by your agent" } as const;
type Origin = keyof typeof ORIGINS;

const SORTS = {
  recent: "Most recent activity",
  newest: "Applied: newest first",
  oldest: "Applied: oldest first",
  company: "Company A–Z",
  events: "Most events",
} as const;
type Sort = keyof typeof SORTS;

const pick = <T extends string>(map: Record<T, unknown>, v: string | undefined): T | "" =>
  v && Object.hasOwn(map, v) ? (v as T) : "";

type Row = {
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
  resume_iteration: string | null;
  resume_version: string | null;
  verification: string;
  origin: string;
  event_count: number;
  interview_count: number;
  match_score: number | null;
  cover_letter: string | null;
  cover_letter_kind: string | null;
};

export default async function ApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string | string[]; since?: string; source?: string; origin?: string; sort?: string }>;
}) {
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 100);
  // Status is a comma-separated list (?status=applied,interviewing). A pill submits its own value, which comes
  // first in the form data, so when the key repeats the first one wins.
  const rawStatus = Array.isArray(sp.status) ? sp.status[0] : sp.status;
  const selected = STATUSES.filter((s) => (rawStatus ?? "").split(",").includes(s));
  const status = selected.join(",");
  const sql = reader();
  const statusFilter = selected.length ? [...selected] : null;
  const since = pick<Period>(PERIODS, sp.since);
  const origin = pick<Origin>(ORIGINS, sp.origin);
  const sort = pick<Sort>(SORTS, sp.sort);
  const appliedSortHref = (() => {
    const p = new URLSearchParams();
    for (const k of ["q", "since", "source", "origin"] as const) if (sp[k]) p.set(k, String(sp[k]));
    if (status) p.set("status", status);
    p.set("sort", sort === "newest" ? "oldest" : "newest");
    return `/applications?${p.toString()}`;
  })();

  // Source options come from the data. "none" selects applications with no source recorded.
  const sources = await safe(
    "application sources",
    sql<{ source: string }[]>`select distinct source from career.v_applications where source is not null order by 1`,
  );
  const sourceList = sources.ok ? sources.data.map((r) => r.source) : [];
  const source = sp.source === "none" || sourceList.includes(sp.source ?? "") ? (sp.source as string) : "";

  // Every value below is a whitelisted key or a bound parameter; nothing from the URL is spliced into SQL.
  const sinceInterval = since ? PERIODS[since].interval : null;
  const when = sql`coalesce(v.applied_at, v.first_seen_at)`;
  const others = sql`
          (${sinceInterval}::text is null or ${when} >= now() - ${sinceInterval}::interval)
      and (${origin || null}::text is null or v.origin::text = ${origin || null}::text)
      and (${source || null}::text is null
           or (${source || null}::text = 'none' and v.source is null)
           or v.source = ${source || null}::text)`;
  const where = sql`
    where (${statusFilter}::text[] is null or v.effective_status = any(${statusFilter}::text[]))
      and ${others}`;
  const order =
    sort === "newest" ? sql`(${when} at time zone career.tz())::date desc nulls last, v.application_id desc`
    : sort === "oldest" ? sql`(${when} at time zone career.tz())::date asc nulls last, v.application_id`
    : sort === "company" ? sql`lower(v.company), lower(v.role)`
    : sort === "events" ? sql`v.event_count desc, coalesce(v.last_status_at, v.applied_at, v.first_seen_at) desc`
    : sql`(coalesce(v.last_status_at, v.applied_at, v.first_seen_at) at time zone career.tz())::date desc, v.application_id desc`;
  const cols = sql`
    v.application_id::text, v.company, v.role, v.status::text, v.effective_status, v.applied_at,
    v.applied_at_verification::text, v.first_seen_at, v.last_status_at, v.source, v.resume_iteration,
    v.resume_version, v.verification::text, v.origin::text, v.event_count::int, v.interview_count::int,
    ap.cover_letter, ap.cover_letter_kind`;

  const result = await safe(
    "applications",
    q
      ? sql<Row[]>`
          select ${cols}, f.match_score::float8 as match_score
            from career.find_applications(${q}) f
            join career.v_applications v on v.application_id = f.application_id
            join career.applications ap on ap.id = v.application_id
           ${where}
           order by ${sort ? order : sql`f.match_score desc, coalesce(v.last_status_at, v.first_seen_at) desc`}`
      : sql<Row[]>`
          select ${cols}, null::float8 as match_score
            from career.v_applications v
            join career.applications ap on ap.id = v.application_id
           ${where}
           order by ${order}
           limit 500`,
  );
  // Count per status under every other filter, so each pill shows what selecting it would add.
  // Headline numbers for the whole tracker, independent of the filters below.
  const headline = await safe(
    "application totals",
    sql<{ sent_10d: number; in_play: number; talking: number; rejected: number; total: number }[]>`
      select count(*) filter (where v.applied_at >= now() - interval '10 days'
                                and v.effective_status not in ('researching', 'started'))::int as sent_10d,
             count(*) filter (where v.effective_status = 'applied')::int as in_play,
             count(*) filter (where v.effective_status in ('recruiter_screen', 'assessment', 'interviewing', 'offer', 'accepted'))::int as talking,
             count(*) filter (where v.effective_status = 'rejected')::int as rejected,
             count(*)::int as total
        from career.v_applications v
        join career.applications a on a.id = v.application_id
       where a.merged_into_id is null`,
  );
  const h = headline.ok ? headline.data[0] : undefined;
  const top = await getHeadline();
  const hl = top.ok ? top.data[0] : undefined;
  const counts = await safe(
    "status counts",
    q
      ? sql<{ s: string; n: number }[]>`
          select v.effective_status as s, count(*)::int as n
            from career.find_applications(${q}) f
            join career.v_applications v on v.application_id = f.application_id
           where ${others} group by 1`
      : sql<{ s: string; n: number }[]>`
          select v.effective_status as s, count(*)::int as n from career.v_applications v where ${others} group by 1`,
  );
  const countOf = new Map(counts.ok ? counts.data.map((r) => [r.s, r.n] as const) : []);
  const totalCount = [...countOf.values()].reduce((a, b) => a + b, 0);
  const toggled = (s: string) =>
    STATUSES.filter((x) => (x === s ? !selected.includes(x as (typeof STATUSES)[number]) : selected.includes(x as (typeof STATUSES)[number]))).join(",");
  const filtered = Boolean(q || status || since || source || origin);

  return (
    <>
      <PageHeader title="Applications" />

      <LeadFigure href="#filters" value={hl ? `${hl.jobs.toLocaleString("en-US")} jobs` : "—"} label={headlineHint(hl)} />
      <div className="stats stats-lead">
        <Stat tone="orange" href="/applications?status=applied,recruiter_screen,assessment,interviewing,offer,accepted,rejected,withdrawn,no_response&since=10d#filters" label="Sent in 10 days" value={h?.sent_10d ?? "—"} />
        <Stat tone="green" href="/applications?status=applied#filters" label="Still in play" value={h?.in_play ?? "—"} />
        <Stat tone="purple" href="/applications?status=recruiter_screen,assessment,interviewing,offer,accepted#filters" label="In conversation" value={h?.talking ?? "—"} />
        <Stat tone="red" href="/applications?status=rejected#filters" label="Rejected" value={h?.rejected ?? "—"} />

      </div>

      <FilterForm action="/applications" className="filter-panel" id="filters">
        {/* First submit button, so Enter in the search box keeps the chosen statuses. */}
        <button className="sr-only" type="submit" tabIndex={-1}>
          Apply
        </button>
        <fieldset className="pills">
          <legend className="sr-only">Status</legend>
          <div className="pill-row">
            <button type="submit" name="status" value="" className="pill" aria-pressed={selected.length === 0}>
              All <span className="pill-count">{totalCount}</span>
            </button>
            {STATUSES.filter((s) => (countOf.get(s) ?? 0) > 0).map((s) => (
              <button
                key={s}
                type="submit"
                name="status"
                value={toggled(s)}
                className="pill"
                aria-pressed={selected.includes(s)}
              >
                {humanize(s)} <span className="pill-count">{countOf.get(s) ?? 0}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <input type="hidden" name="status" value={status} />
        <div className="filters">
        <input type="search" name="q" defaultValue={q} placeholder="Search" aria-label="Search company or role" maxLength={100} />
        <details className="more-filters" open={Boolean(since || source || origin || sort)}>
        <summary>Filters</summary>
        <div className="more-filters-body">
        <select name="since" defaultValue={since} aria-label="Applied within">
          <option value="">Any time</option>
          {(Object.keys(PERIODS) as Period[]).map((k) => (
            <option key={k} value={k}>
              {PERIODS[k].label}
            </option>
          ))}
        </select>
        <select name="source" defaultValue={source} aria-label="Source">
          <option value="">All sources</option>
          {sourceList.map((x) => (
            <option key={x} value={x}>
              {humanize(x)}
            </option>
          ))}
          <option value="none">Source not recorded</option>
        </select>
        <select name="origin" defaultValue={origin} aria-label="Recorded via">
          <option value="">Any record type</option>
          {(Object.keys(ORIGINS) as Origin[]).map((k) => (
            <option key={k} value={k}>
              {ORIGINS[k]}
            </option>
          ))}
        </select>
        <select name="sort" defaultValue={sort} aria-label="Sort">
          <option value="">{q ? "Best match" : SORTS.recent}</option>
          {(Object.keys(SORTS) as Sort[])
            .filter((k) => k !== "recent")
            .map((k) => (
              <option key={k} value={k}>
                {SORTS[k]}
              </option>
            ))}
        </select>
        </div>
        </details>
        {(filtered || sort) && (
          <Link href="/applications" className="small">
            Clear
          </Link>
        )}
        </div>
      </FilterForm>

      {!result.ok ? (
        <DbError what="applications" />
      ) : result.data.length === 0 ? (
        filtered ? (
          <Empty>
            No matches. <Link href="/applications">Clear filters</Link>
          </Empty>
        ) : (
          <Empty>No applications yet.</Empty>
        )
      ) : (
        <>
          <p className="muted small">
            {result.data.length} {result.data.length === 1 ? "application" : "applications"}
            {since ? ` in the ${PERIODS[since].label.toLowerCase()}` : ""}
            {q ? ", best 25 matches" : ""}
          </p>
          <div className="table-wrap stack">
            <table>
              <thead>
                <tr>
                  <th>Company / role</th>
                  <th>Status</th>
                  <th aria-sort={sort === "newest" ? "descending" : sort === "oldest" ? "ascending" : "none"}>
                    <a
                      className="th-sort"
                      href={appliedSortHref}
                      title={sort === "newest" ? "Sort by applied date, oldest first" : "Sort by applied date, newest first"}
                    >
                      Applied
                      <span aria-hidden="true">{sort === "newest" ? " ↓" : sort === "oldest" ? " ↑" : " ↕"}</span>
                    </a>
                  </th>
                  <th>Cover letter</th>
                </tr>
              </thead>
              <tbody>
                {result.data.map((a) => (
                  <tr key={a.application_id}>
                    <td data-label="Company / role">
                      <Link href={`/applications/${a.application_id}`}>{a.company}</Link>
                      <div className="muted small">{a.role}</div>
                    </td>
                    <td data-label="Status">
                      <StatusBadge status={a.effective_status} />
                    </td>
                    <td data-label="Applied" className="nowrap">
                      {a.applied_at ? (
                        <>
                          {fmtDate(a.applied_at)}
                        </>
                      ) : (
                        <span className="muted">Unknown</span>
                      )}
                    </td>
                    <td data-label="Cover letter" className={a.cover_letter ? undefined : "cell-empty"}>
                      {a.cover_letter ? (
                        <details className="letter">
                          <summary>{a.cover_letter_kind === "written_answers" ? "Written answers" : "Read letter"}</summary>
                          <div className="letter-body">{a.cover_letter}</div>
                        </details>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}
