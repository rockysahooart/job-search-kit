import Link from "next/link";
import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { getMe } from "@/lib/me";
import { fmtCalendarDate, humanize } from "@/lib/format";
import { DbError, Empty, ExternalLink, PageHeader, Section } from "@/components/ui";
import { callScript } from "@/lib/callScript";
import { CalledBox } from "./CalledBox";
import { POSITIONS, milesFrom, positionsOf, type Position } from "@/lib/leadSort";

export const dynamic = "force-dynamic";
export const metadata = { title: "Phone Leads", robots: { index: false, follow: false } };

// Public front-desk numbers for companies that have not answered an
// application, so the user can call and ask to be transferred. Numbers come
// only from company sites, SEC filings, or official listings (scripts/load_phone_leads.py).
// A rejection recorded by the Gmail sync removes the company (migration 0500).

type Lead = {
  id: string;
  company: string;
  role: string | null;
  applied_on: Date | null;
  application_id: string | null;
  reply_status: string;
  phone: string | null;
  line_type: string;
  office_city: string | null;
  is_home_region: boolean;
  is_home_city: boolean;
  source_url: string | null;
  number_check: string;
  verdict: string;
  verdict_reason: string | null;
  notes: string | null;
  call_status: string;
  called_on: Date | null;
  call_note: string | null;
};

const VERDICTS = { call: "Call", maybe: "Maybe", skip: "Skip" } as const;
const REGIONS = { city: "My city", region: "My region" } as const;
const VERDICT_TONE: Record<string, string> = { call: "good", maybe: "warn", skip: "muted" };

type Verdict = keyof typeof VERDICTS;
type Region = keyof typeof REGIONS;

function pick<T extends string>(options: Record<T, string>, v: string | undefined): T | "" {
  return v && Object.prototype.hasOwnProperty.call(options, v) ? (v as T) : "";
}

// A tel: link only for a plain number (digits, spaces, + . - ( ) and an x extension).
function telHref(phone: string): string | null {
  if (!/^[\d\s+().\-]+(\s*(x|ext\.?)\s*\d+)?$/i.test(phone)) return null;
  const [main, ext] = phone.split(/\s*(?:x|ext\.?)\s*/i);
  const digits = main.replace(/[^\d+]/g, "");
  if (digits.replace(/\D/g, "").length < 7) return null;
  return `tel:${digits}${ext ? `,${ext.replace(/\D/g, "")}` : ""}`;
}

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ verdict?: string; region?: string; script?: string; sort?: string; pos?: string | string[] }> }) {
  const sp = await searchParams;
  const verdict = pick<Verdict>(VERDICTS, sp.verdict);
  const region = pick<Region>(REGIONS, sp.region);
  const scriptId = sp.script && /^\d+$/.test(sp.script) ? sp.script : "";
  const sort = sp.sort === "closest" ? "closest" : "";
  const posList = (Array.isArray(sp.pos) ? sp.pos : sp.pos ? [sp.pos] : []).filter((p): p is Position => p in POSITIONS);
  const pos = new Set<Position>(posList);
  const sql = reader();
  const me = await getMe();
  // Keeps the filters and sort when opening or closing a script panel.
  const href = (extra: Record<string, string>) => {
    const q = new URLSearchParams();
    if (verdict) q.set("verdict", verdict);
    if (region) q.set("region", region);
    if (sort) q.set("sort", sort);
    for (const p of pos) q.append("pos", p);
    for (const [k, v] of Object.entries(extra)) q.set(k, v);
    const s = q.toString();
    return s ? `/leads?${s}` : "/leads";
  };

  const result = await safe(
    "Phone leads",
    sql<Lead[]>`
      select id::text, company, role, applied_on, application_id::text, reply_status, phone, line_type, office_city,
             is_home_region, is_home_city, source_url, number_check, verdict, verdict_reason, notes, call_status, called_on, call_note
        from career.phone_leads
       where removed_at is null
         and (${verdict || null}::text is null or verdict = ${verdict || null}::text)
         and (${region || null}::text is null
              or (${region || null}::text = 'city' and is_home_city)
              or (${region || null}::text = 'region' and is_home_region))
       order by case verdict when 'call' then 0 when 'maybe' then 1 else 2 end,
                is_home_city desc, is_home_region desc, applied_on desc nulls last, company`,
  );
  const totals = await safe(
    "Phone lead totals",
    sql<{ n: number; call: number; maybe: number; skip: number; near: number; called: number }[]>`
      select count(*)::int as n,
             count(*) filter (where verdict = 'call')::int as call,
             count(*) filter (where verdict = 'maybe')::int as maybe,
             count(*) filter (where verdict = 'skip')::int as skip,
             count(*) filter (where is_home_region and phone is not null)::int as near,
             count(*) filter (where call_status <> 'not_called')::int as called
        from career.phone_leads
       where removed_at is null`,
  );
  const removed = await safe(
    "Removed phone leads",
    sql<{ id: string; company: string; phone: string | null; removed_reason: string | null; removed_at: Date }[]>`
      select id::text, company, phone, removed_reason, removed_at
        from career.phone_leads
       where removed_at is not null
       order by removed_at desc, company`,
  );
  const t = totals.ok ? totals.data[0] : null;
  const filtered = Boolean(verdict || region || sort || pos.size);
  // Position filter and the distance sort run here: both are derived, not stored.
  const VORDER: Record<string, number> = { call: 0, maybe: 1, skip: 2 };
  const leads = result.ok
    ? result.data
        .filter((l) => pos.size === 0 || positionsOf(l.role, me.titles).some((p) => pos.has(p)))
        .map((l) => ({ ...l, miles: milesFrom(me.home, l.office_city) }))
    : [];
  if (sort === "closest") {
    leads.sort(
      (a, b) =>
        (a.miles ?? Infinity) - (b.miles ?? Infinity) ||
        (VORDER[a.verdict] ?? 3) - (VORDER[b.verdict] ?? 3) ||
        String(b.applied_on ?? "").localeCompare(String(a.applied_on ?? "")),
    );
  }

  return (
    <>
      <PageHeader title="Phone Leads" />
      {t && (
        <p className="muted">
          {t.n} companies · {t.call} to call · {t.maybe} maybe · {t.skip} skip · {t.near} near you
          {t.called ? ` · ${t.called} called` : ""}. Ask the front desk to transfer you to recruiting or the hiring team about your application.
        </p>
      )}

      <form className="filters leads-filters" method="get" aria-label="Filter leads">
        <select name="verdict" defaultValue={verdict} aria-label="Verdict">
          <option value="">Any verdict</option>
          {(Object.keys(VERDICTS) as Verdict[]).map((k) => (
            <option key={k} value={k}>
              {VERDICTS[k]}
            </option>
          ))}
        </select>
        <select name="region" defaultValue={region} aria-label="Region">
          <option value="">Anywhere</option>
          {(Object.keys(REGIONS) as Region[]).map((k) => (
            <option key={k} value={k}>
              {REGIONS[k]}
            </option>
          ))}
        </select>
        <select name="sort" defaultValue={sort} aria-label="Sort">
          <option value="">Call first</option>
          <option value="closest">Closest to me</option>
        </select>
        <details className="pos-menu">
          <summary>Position{pos.size ? ` (${pos.size})` : ""}</summary>
          <fieldset>
            <legend className="small muted">Show roles that are</legend>
            {(Object.keys(POSITIONS) as Position[]).map((k) => (
              <label key={k}>
                <input type="checkbox" name="pos" value={k} defaultChecked={pos.has(k)} /> {POSITIONS[k]}
              </label>
            ))}
          </fieldset>
        </details>
        <button className="btn" type="submit">
          Apply
        </button>
        {filtered && (
          <Link href="/leads" className="small">
            Clear
          </Link>
        )}
      </form>

      <Section title="Phone leads" aside={result.ok ? `${leads.length} shown · ${sort === "closest" ? "Closest first; no city listed last" : "Call first, nearby on top"}` : undefined}>
        {!result.ok ? (
          <DbError what="phone leads" />
        ) : leads.length === 0 ? (
          <Empty>{filtered ? "No leads match these filters." : "No phone leads yet. Your agent adds them."}</Empty>
        ) : (
          <div className="table-wrap stack">
            <table className="leads-table">
              <colgroup>
                <col className="c-company" />
                <col className="c-phone" />
                <col className="c-verdict" />
                <col className="c-notes" />
                <col className="c-called" />
                <col className="c-script" />
              </colgroup>
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Phone</th>
                  <th>Contact?</th>
                  <th>Notes</th>
                  <th>Called</th>
                  <th>Script</th>
                </tr>
              </thead>
              <tbody>
                {leads.map((l) => {
                  const tel = l.phone ? telHref(l.phone) : null;
                  const calledDetail = [
                    l.called_on ? fmtCalendarDate(l.called_on) : null,
                    l.call_status !== "called" && l.call_status !== "not_called" ? humanize(l.call_status) : null,
                    l.call_note,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <tr key={l.id}>
                      <td data-label="Company">
                        {l.application_id ? <Link href={`/applications/${l.application_id}`}>{l.company}</Link> : l.company}
                        <div className="small">{l.role}</div>
                        <div className="small muted">
                          Applied {fmtCalendarDate(l.applied_on)}
                          {l.reply_status === "auto_rejected" ? " · Auto-rejected" : ""}
                        </div>
                      </td>
                      <td data-label="Phone">
                        {l.phone ? (
                          <span className="nowrap">{tel ? <a href={tel}>{l.phone}</a> : l.phone}</span>
                        ) : (
                          <span className="muted">Not found</span>
                        )}
                        {l.line_type !== "not found" && (
                          <div className="small muted">
                            {[l.line_type, l.office_city, sort === "closest" && l.miles != null && l.miles > 25 ? `~${l.miles.toLocaleString("en-US")} mi` : null]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        )}
                        {l.number_check === "verify" && <div className="small">Verify first</div>}
                      </td>
                      <td data-label="Contact?">
                        <span className={`badge badge-${VERDICT_TONE[l.verdict] ?? "neutral"}`}>{VERDICTS[l.verdict as Verdict] ?? humanize(l.verdict)}</span>
                        {l.verdict_reason && <div className="small">{l.verdict_reason}</div>}
                      </td>
                      <td data-label="Notes" className="small">
                        {l.notes || <span className="muted">—</span>}
                        {l.source_url && (
                          <div>
                            <ExternalLink href={l.source_url}>Source</ExternalLink>
                          </div>
                        )}
                      </td>
                      <td data-label="Called">
                        <CalledBox id={l.id} company={l.company} initial={l.call_status !== "not_called"} detail={calledDetail || null} />
                      </td>
                      <td data-label="Script">
                        {l.verdict === "call" ? (
                          <Link href={href({ script: l.id })} scroll={false} className="btn btn-small script-cta" aria-label={`Call script for ${l.company}`}>
                            Script
                          </Link>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      {(() => {
        // The side panel: only for a lead marked "call".
        const lead = scriptId && result.ok ? result.data.find((l) => l.id === scriptId && l.verdict === "call") : undefined;
        if (!lead) return null;
        const sc = callScript(lead, me);
        const tel = lead.phone ? telHref(lead.phone) : null;
        return (
          <>
            <Link href={href({})} scroll={false} className="script-backdrop" aria-label="Close script" />
            <aside className="script-panel" role="dialog" aria-modal="true" aria-labelledby="script-title">
              <div className="script-head">
                <div>
                  <div className="small muted">Call script</div>
                  <h2 id="script-title">{lead.company}</h2>
                  <div className="small">
                    {lead.phone && (tel ? <a href={tel}>{lead.phone}</a> : lead.phone)}
                    {lead.office_city ? ` · ${lead.office_city}` : ""}
                  </div>
                </div>
                <Link href={href({})} scroll={false} className="script-close" aria-label="Close script">
                  ✕
                </Link>
              </div>
              <section>
                <h3>1 · Introduction</h3>
                <p>{sc.intro}</p>
              </section>
              <section>
                <h3>2 · Questions</h3>
                <ol>
                  {sc.questions.map((q) => (
                    <li key={q}>{q}</li>
                  ))}
                </ol>
              </section>
              <section>
                <h3>3 · Closing</h3>
                <p>{sc.closing}</p>
              </section>
              <p className="small muted">{sc.tip}</p>
              {lead.notes && <p className="small muted">Note: {lead.notes}</p>}
            </aside>
          </>
        );
      })()}

      {removed.ok && removed.data.length > 0 && (
        <Section title="Removed after a rejection" aside={`${removed.data.length} · taken off automatically when the Gmail sync records a rejection`}>
          <ul className="small">
            {removed.data.map((r) => (
              <li key={r.id}>
                {r.company} <span className="muted">· {r.removed_reason ?? "Rejected"}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
