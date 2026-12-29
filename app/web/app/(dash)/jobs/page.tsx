import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { getMe, times } from "@/lib/me";
import { fmtDateTime, fmtMoney, fmtRelative, humanize } from "@/lib/format";
import { FilterForm } from "@/components/FilterForm";
import { DbError, Empty, ExternalLink, Operational, PageHeader, Section } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Job Feed" };

type Posting = {
  id: string;
  title: string;
  company: string;
  location: string | null;
  work_mode: string | null;
  url: string | null;
  external_job_id: string | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  posted_at: Date | null;
  discovered_at: Date;
  posting_status: string;
  fit_score: string | null;
  fit_notes: string | null;
  verification: string;
  source_kind: string;
  source_ref: string | null;
  source: string | null;
  applied_to_company: boolean;
  feed_code: string | null;
  blocked: boolean;
  route: string;
  is_lead: boolean;
};
type LastRun = {
  started_at: Date;
  status: string;
  boards_ok: number;
  boards_failed: number;
  jobs_new: number;
};
type FeedSource = {
  id: number;
  code: string;
  name: string;
  kind: string;
  endpoint: string | null;
  enabled: boolean;
  terms_note: string | null;
  min_interval_min: number;
  last_fetched_at: Date | null;
  last_status: string | null;
  last_error: string | null;
};

function salary(p: Posting) {
  if (p.salary_min == null && p.salary_max == null) return null;
  const cur = p.salary_currency ?? "USD";
  if (p.salary_min != null && p.salary_max != null) return `${fmtMoney(p.salary_min, cur)}–${fmtMoney(p.salary_max, cur)}`;
  return fmtMoney(p.salary_min ?? p.salary_max, cur);
}

// Where the application is filled out, read from the apply URL's host.
const PLATFORMS: [RegExp, string][] = [
  [/greenhouse\.io$/, "Greenhouse"],
  [/lever\.co$/, "Lever"],
  [/ashbyhq\.com$/, "Ashby"],
  [/workable\.com$/, "Workable"],
  [/myworkdayjobs\.com$|workday\.com$/, "Workday"],
  [/icims\.com$/, "iCIMS"],
  [/paycomonline\.(net|com)$/, "Paycom"],
  [/smartrecruiters\.com$/, "SmartRecruiters"],
  [/taleo\.net$/, "Taleo"],
  [/successfactors\.(com|eu)$|sapsf\.com$/, "SuccessFactors"],
  [/bamboohr\.com$/, "BambooHR"],
  [/jobvite\.com$/, "Jobvite"],
  [/rippling\.com$/, "Rippling"],
  [/oraclecloud\.com$/, "Oracle"],
  [/linkedin\.com$/, "LinkedIn"],
  [/forms\.gle$/, "Google Forms"],
];
const AUTO_PLATFORMS = new Set(["Greenhouse", "Lever", "Ashby", "Workable", "Google Forms", "Email"]);
const FEED_LABEL: Record<string, string> = {
  greenhouse_boards: "Greenhouse job board",
  ashby_postings: "Ashby job board",
  lever_postings: "Lever job board",
};

type YNU = "yes" | "no" | "unknown";
const YNU_LABEL: Record<YNU, string> = { yes: "Yes", no: "No", unknown: "Unknown" };

function platformOf(p: Posting): string {
  const url = p.url ?? "";
  if (url.startsWith("mailto:")) return "Email";
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "Unknown";
  }
  const host = u.hostname.toLowerCase();
  if (host === "docs.google.com" && u.pathname.startsWith("/forms")) return "Google Forms";
  for (const [re, name] of PLATFORMS) if (re.test(host)) return name;
  // A company careers page fed by an ATS board embeds that ATS's form.
  const feed = `${p.source ?? ""} ${p.feed_code ?? ""}`;
  if (/greenhouse/i.test(feed) || /[?&]gh_jid=/.test(url)) return "Greenhouse";
  if (/ashby/i.test(feed)) return "Ashby";
  if (/lever/i.test(feed)) return "Lever";
  return "Company site";
}
// career.apply_route decides, so this page, the leads page and the agent always agree.
function accountOf(p: Posting): YNU {
  return p.route === "no_account" ? "no" : p.route === "unknown" ? "unknown" : "yes";
}
function autoOf(platform: string, account: YNU, blocked: boolean): YNU {
  if (blocked || account === "yes") return "no";
  if (account === "no" && AUTO_PLATFORMS.has(platform)) return "yes";
  return "unknown";
}
function sourceOf(p: Posting, platform: string): string {
  if (p.source) return p.source;
  if (p.feed_code && FEED_LABEL[p.feed_code]) return FEED_LABEL[p.feed_code];
  if (["Greenhouse", "Lever", "Ashby", "Workable"].includes(platform)) return `${platform} job board`;
  return humanize(p.source_kind);
}

// Posted-age buckets, by the posting's own date or, when missing, when it was first seen.
const AGES: [string, string, number][] = [
  ["24h", "Last 24 hours", 1],
  ["3d", "1–3 days", 3],
  ["7d", "3–7 days", 7],
  ["14d", "7–14 days", 14],
  ["21d", "14–21 days", 21],
  ["older", "Older", Infinity],
];
function ageOf(d: Date): string {
  const days = (Date.now() - new Date(d).getTime()) / 86_400_000;
  return AGES.find(([, , max]) => days <= max)![0];
}

const SORTS = { newest: "Newest posted", fit: "Best fit", company: "Company A–Z" } as const;
type Sort = keyof typeof SORTS;
type Facet = "src" | "account" | "auto" | "age";
const SWITCHES = {
  no_account: "No account needed",
  remote: "Remote",
  home: "Near me",
  hide_applied: "Hide applied",
  new: "New today",
} as const;
type Switch = keyof typeof SWITCHES;
type Param = string | string[] | undefined;
type Sp = Partial<Record<"q" | "sort" | Facet | Switch, Param>>;

const first = (v: Param) => (Array.isArray(v) ? v[0] : v) ?? "";
const list = (v: Param) => first(v).split(",").map((x) => x.trim()).filter(Boolean);

export default async function JobsPage({ searchParams }: { searchParams: Promise<Sp> }) {
  const sp = await searchParams;
  const sql = reader();
  const [postings, sources, lastRun] = await Promise.all([
    safe(
      "job postings",
      sql<Posting[]>`
        select p.id::text, p.title, c.name as company, p.location, p.work_mode, p.url, p.external_job_id,
               p.salary_min, p.salary_max, p.salary_currency, p.posted_at, p.discovered_at, p.posting_status,
               p.fit_score::text, p.fit_notes, p.verification::text, p.source_kind::text, p.source_ref,
               s.name as source,
               exists (select 1 from career.applications a where a.company_id = p.company_id) as applied_to_company,
               p.feed_code,
               case when p.account_needed then 'account' when p.account_needed is false then 'no_account'
                    else career.apply_route(p.url, p.feed_code) end as route,
               p.lead_note is not null as is_lead,
               -- A known blocker to filling the form automatically, recorded on the queue or the application.
               (exists (select 1 from career.application_queue q
                         where q.job_posting_id = p.id
                           and concat_ws(' ', q.notes, q.needs_user::text, q.unanswered::text, q.review_packet::text)
                               ~* '(captcha|assessment|signature|arbitration|declaration)')
                or exists (select 1 from career.applications a2
                         where a2.job_posting_id = p.id
                           and a2.notes ~* '(captcha|assessment|signature|arbitration|declaration)')) as blocked
          from career.job_postings p
          join career.companies c on c.id = p.company_id
          left join career.application_sources s on s.id = p.source_id
         where not p.dismissed
         order by p.posting_status = 'open' desc, p.discovered_at desc
         limit 500`,
    ),
    safe(
      "feed sources",
      sql<FeedSource[]>`
        select id, code, name, kind, endpoint, enabled, terms_note, min_interval_min, last_fetched_at, last_status, last_error
          from career.job_feed_sources order by enabled desc, name`,
    ),
    safe(
      "last discovery run",
      sql<LastRun[]>`
        select started_at, status, boards_ok, boards_failed, jobs_new
          from career.job_discovery_runs
         where status <> 'running' and trigger in ('schedule', 'manual')
         order by id desc
         limit 1`,
    ),
  ]);
  const run = lastRun.ok ? lastRun.data[0] : undefined;
  const me = await getMe();
  const city = me.city?.toLowerCase();
  const isHome = (location: string | null) => Boolean(city && (location ?? "").toLowerCase().includes(city));

  // Every row with its derived fields.
  const rows = (postings.ok ? postings.data : []).map((p) => {
    const platform = platformOf(p);
    const account = accountOf(p);
    const when = p.posted_at ?? p.discovered_at;
    return {
      p,
      platform,
      account,
      auto: autoOf(platform, account, p.blocked),
      when,
      src: sourceOf(p, platform),
      age: ageOf(when),
      remote: p.work_mode === "remote" || /remote/i.test(p.location ?? ""),
      home: isHome(p.location),
      fresh: Date.now() - new Date(p.discovered_at).getTime() <= 86_400_000,
    };
  });
  type R = (typeof rows)[number];

  const q = first(sp.q).trim().slice(0, 100);
  const sort: Sort = first(sp.sort) in SORTS ? (first(sp.sort) as Sort) : "newest";
  const on = Object.fromEntries((Object.keys(SWITCHES) as Switch[]).map((k) => [k, first(sp[k]) === "1"])) as Record<Switch, boolean>;
  const sel: Record<Facet, string[]> = { src: list(sp.src), account: list(sp.account), auto: list(sp.auto), age: list(sp.age) };
  const val = (r: R, f: Facet): string => r[f];
  const basic = (r: R) =>
    (!q || `${r.p.title} ${r.p.company} ${r.p.location ?? ""}`.toLowerCase().includes(q.toLowerCase())) &&
    (!on.no_account || (r.account === "no" && !r.p.is_lead)) &&
    (!on.remote || r.remote) &&
    (!on.home || r.home) &&
    (!on.hide_applied || !r.p.applied_to_company) &&
    (!on.new || r.fresh);
  const passes = (r: R, skip?: Facet) =>
    basic(r) && (Object.keys(sel) as Facet[]).every((f) => f === skip || sel[f].length === 0 || sel[f].includes(val(r, f)));

  const shown = rows.filter((r) => passes(r));
  shown.sort((a, b) =>
    sort === "fit" ? Number(b.p.fit_score ?? -1) - Number(a.p.fit_score ?? -1) || +new Date(b.when) - +new Date(a.when)
    : sort === "company" ? a.p.company.localeCompare(b.p.company) || a.p.title.localeCompare(b.p.title)
    : (a.p.posting_status === "open" ? 0 : 1) - (b.p.posting_status === "open" ? 0 : 1) || +new Date(b.when) - +new Date(a.when),
  );

  // Pill options with counts, each counted under every other active filter.
  const counts = (f: Facet) => {
    const m = new Map<string, number>();
    for (const r of rows) if (passes(r, f)) m.set(val(r, f), (m.get(val(r, f)) ?? 0) + 1);
    return m;
  };
  const ynu: [string, string][] = (["yes", "no", "unknown"] as YNU[]).map((k) => [k, YNU_LABEL[k]]);
  const FACETS: { key: Facet; legend: string; options: [string, string][] }[] = [
    { key: "src", legend: "Source", options: [...new Set(rows.map((r) => r.src))].sort((a, b) => a.localeCompare(b)).map((k) => [k, k]) },
    { key: "account", legend: "Account needed", options: ynu },
    { key: "auto", legend: "Can be filled out automatically", options: ynu },
    { key: "age", legend: "Posted", options: AGES.map(([k, label]) => [k, label]) },
  ];
  const activeAdvanced = (Object.values(sel) as string[][]).reduce((n, v) => n + v.length, 0);
  const toggled = (f: Facet, k: string) => (sel[f].includes(k) ? sel[f].filter((x) => x !== k) : [...sel[f], k]).join(",");
  const anyFilter = q || activeAdvanced > 0 || sort !== "newest" || Object.values(on).some(Boolean);

  return (
    <>
      <PageHeader title="Job Feed" />

      <FilterForm action="/jobs" className="feed-controls">
        <div className="filters">
          <input type="search" name="q" defaultValue={q} placeholder="Search" aria-label="Search postings" maxLength={100} />
        </div>
        <div className="pill-row" role="group" aria-label="Quick filters">
          {(Object.keys(SWITCHES) as Switch[]).map((k) => (
            <button key={k} type="submit" name={k} value={on[k] ? "" : "1"} className="pill switch" aria-pressed={on[k]}>
              {k === "home" && me.city ? me.city : SWITCHES[k]}
            </button>
          ))}
          {anyFilter && (
            <a href="/jobs" className="small clear-link">
              Clear
            </a>
          )}
        </div>
        <details className="advanced" open={activeAdvanced > 0 || (sort !== "newest" && Boolean(sort))}>
          <summary>
            Filters{activeAdvanced > 0 ? <span className="pill-count"> ({activeAdvanced} on)</span> : null}
          </summary>
          <div className="advanced-body">
            <select name="sort" defaultValue={sort === "newest" ? "" : sort} aria-label="Sort">
              {(Object.keys(SORTS) as Sort[]).map((k) => (
                <option key={k} value={k === "newest" ? "" : k}>
                  {SORTS[k]}
                </option>
              ))}
            </select>
            {FACETS.map((f) => {
              const c = counts(f.key);
              return (
                <fieldset className="pills" key={f.key}>
                  <legend>{f.legend}</legend>
                  <div className="pill-row">
                    {f.options.map(([k, label]) => (
                      <button key={k} type="submit" name={f.key} value={toggled(f.key, k)} className="pill" aria-pressed={sel[f.key].includes(k)}>
                        {label} <span className="pill-count">{c.get(k) ?? 0}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>
              );
            })}
          </div>
        </details>
        {(Object.keys(SWITCHES) as Switch[]).map((k) => (
          <input key={k} type="hidden" name={k} value={on[k] ? "1" : ""} />
        ))}
        {(Object.keys(sel) as Facet[]).map((f) => (
          <input key={f} type="hidden" name={f} value={sel[f].join(",")} />
        ))}
      </FilterForm>

      {!postings.ok ? (
        <DbError what="job postings" />
      ) : rows.length === 0 ? (
        <Empty>No postings yet.</Empty>
      ) : shown.length === 0 ? (
        <Empty>
          No matches. <a href="/jobs">Clear filters</a>
        </Empty>
      ) : (
        <>
          <p className="muted small">
            {shown.length} of {rows.length} postings
          </p>
          <div className="table-wrap stack">
            <table className="feed">
              <thead>
                <tr>
                  <th>Role</th>
                  <th className="num">Fit</th>
                  <th>Posted</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(({ p, account, when, remote }) => (
                  <tr key={p.id}>
                    <td data-label="Role">
                      <strong>{p.company}</strong>
                      <div>
                        <ExternalLink href={p.url}>{p.title}</ExternalLink>
                      </div>
                      <div className="muted">
                        {[
                          p.location ?? (remote ? "Remote" : null),
                          salary(p),
                          account === "no" ? "No account" : account === "yes" ? "Account needed" : null,
                          p.applied_to_company ? "Applied here before" : null,
                          p.posting_status !== "open" ? humanize(p.posting_status) : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </td>
                    <td data-label="Fit" className="num">
                      {p.fit_score ?? <span className="muted">—</span>}
                    </td>
                    <td data-label="Posted" className="nowrap muted">
                      {fmtRelative(when)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <Operational>
        {me.feedTimes.length > 0 ? `The feed refreshes every day at ${times(me.feedTimes)}` : "The feed refreshes when you ask your agent"}. It reads public job boards.
        {run && (
          <>
            {" "}Last run {fmtDateTime(run.started_at)}: {run.boards_ok} boards read
            {run.boards_failed ? `, ${run.boards_failed} failed` : ""}, {run.jobs_new} new postings.
          </>
        )}
      </Operational>

      <details className="advanced">
        <summary>Feed sources{sources.ok ? <span className="pill-count"> ({sources.data.length})</span> : null}</summary>
        <Section title="Feed sources">
          {!sources.ok ? (
            <DbError what="feed sources" />
          ) : sources.data.length === 0 ? (
            <Empty>No feed sources configured.</Empty>
          ) : (
            <div className="table-wrap stack">
              <table>
                <thead>
                  <tr>
                    <th>Source</th>
                    <th>Kind</th>
                    <th>Enabled</th>
                    <th>Last fetched</th>
                    <th>Why access is permitted</th>
                  </tr>
                </thead>
                <tbody>
                  {sources.data.map((s) => (
                    <tr key={s.id}>
                      <td data-label="Source">
                        <ExternalLink href={s.endpoint}>{s.name}</ExternalLink>
                        <div className="muted small">
                          <code>{s.code}</code> · every {s.min_interval_min} min at most
                        </div>
                      </td>
                      <td data-label="Kind">{humanize(s.kind)}</td>
                      <td data-label="Enabled">
                        {s.enabled ? <span className="badge badge-good">Enabled</span> : <span className="badge badge-neutral">Disabled</span>}
                      </td>
                      <td data-label="Last fetched">
                        {s.last_fetched_at ? fmtDateTime(s.last_fetched_at) : <span className="muted">Never</span>}
                        {s.last_status && <div className="small">{s.last_status}</div>}
                        {s.last_error && <div className="small">{s.last_error}</div>}
                      </td>
                      <td data-label="Permitted">{s.terms_note ?? <span className="muted">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      </details>
    </>
  );
}
