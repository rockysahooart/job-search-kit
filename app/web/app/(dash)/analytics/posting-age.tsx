import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { DbError, Section } from "@/components/ui";

type Row = {
  bucket: number;
  n: number;
  positive: number;
  rejected: number;
  no_reply: number;
  med_days: string | null;
};

const LABELS = ["0 to 1 days", "2 to 7 days", "8 to 14 days", "15 to 30 days", "31+ days"];

// How old the posting was at the time of applying, against what came back. Only applications sent
// 4+ days ago, so fresh ones have had time to get an answer.
const SQL = `
with b as (
  select *, case when age_days < 2 then 1 when age_days < 8 then 2 when age_days < 15 then 3
                 when age_days < 31 then 4 else 5 end as bucket
    from career.v_posting_age
   where applied_at <= now() - interval '4 days'
)
select bucket,
       count(*)::int as n,
       count(positive_at)::int as positive,
       count(*) filter (where rejected_at is not null and positive_at is null)::int as rejected,
       count(*) filter (where rejected_at is null and positive_at is null)::int as no_reply,
       round((percentile_cont(0.5) within group (order by
         extract(epoch from (coalesce(positive_at, rejected_at) - applied_at)) / 86400.0))::numeric, 1)::text as med_days
  from b group by bucket order by bucket`;

function pct(k: number, n: number) {
  return n ? Math.round((k / n) * 100) : 0;
}

export async function PostingAge() {
  const sql = reader();
  const [rows, cov] = await Promise.all([
    safe("posting age", sql.unsafe<Row[]>(SQL)),
    safe(
      "posting age coverage",
      sql<{ dated: number; total: number }[]>`
        select (select count(*) from career.v_posting_age)::int as dated,
               (select count(*) from career.applications where merged_into_id is null and applied_at is not null)::int as total`,
    ),
  ]);
  if (!rows.ok) return <Section title="Posting age and replies"><DbError what="posting age" /></Section>;
  const data = rows.data;
  const fresh = data.find((r) => r.bucket === 1);
  const old = data.find((r) => r.bucket === 5);
  const replied = (r?: Row) => (r ? r.positive + r.rejected : 0);
  const c = cov.ok ? cov.data[0] : undefined;

  if (data.length === 0) return null;
  return (
    <Section
      title="Posting age and replies"
      aside={c ? `${c.dated} of ${c.total} applications have a posting date` : undefined}
    >
      {fresh && old && fresh.n >= 10 && old.n >= 10 && (
        <p className="lead-line">
          Postings over a month old answered {pct(replied(old), old.n)}% of your applications, and postings under two
          days old answered {pct(replied(fresh), fresh.n)}%.{" "}
          {pct(replied(old), old.n) >= pct(replied(fresh), fresh.n)
            ? "An old posting is still worth applying to."
            : "Fresh postings answer more often."}
        </p>
      )}
      <div className="table-wrap stack">
        <table className="age-table">
          <thead>
            <tr>
              <th>Posted before applying</th>
              <th className="num">Applications</th>
              <th>Replies</th>
              <th className="num">Interview or test</th>
              <th className="num">Rejected</th>
              <th className="num">Days to reply</th>
            </tr>
          </thead>
          <tbody>
            {data.map((r) => (
              <tr key={r.bucket}>
                <td data-label="Posted before applying">{LABELS[r.bucket - 1]}</td>
                <td data-label="Applications" className="num">{r.n}</td>
                <td data-label="Replies">
                  <span className="split-bar" aria-label={`${pct(replied(r), r.n)}% replied`}>
                    <span className="split-pos" style={{ width: `${pct(r.positive, r.n)}%` }} />
                    <span className="split-rej" style={{ width: `${pct(r.rejected, r.n)}%` }} />
                  </span>
                  <span className="split-pct">{pct(replied(r), r.n)}%</span>
                </td>
                <td data-label="Interview or test" className="num">{r.positive}</td>
                <td data-label="Rejected" className="num">{r.rejected}</td>
                <td data-label="Days to reply" className="num">{r.med_days ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">
        Green is an interview, screen or assessment; red is a rejection. Applications sent in the last four days are
        left out.
      </p>
    </Section>
  );
}
