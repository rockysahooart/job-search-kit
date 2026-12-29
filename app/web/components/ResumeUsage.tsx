import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { DbError, Section } from "@/components/ui";

type Row = {
  resume: string;
  file: string | null;
  file_count: number;
  applications: number;
  positive: number;
  rejected: number;
  no_reply: number;
};

// File names break only after an underscore, never inside a word.
function breakable(name: string) {
  return name.split("_").flatMap((part, i, all) => (i < all.length - 1 ? [part + "_", <wbr key={i} />] : [part]));
}

// The ten resumes sent most, with what came back for each.
export async function ResumeUsage() {
  const sql = reader();
  const [rows, cov] = await Promise.all([
    safe("resume usage", sql<Row[]>`select * from career.v_resume_usage order by applications desc limit 10`),
    safe(
      "resume coverage",
      sql<{ known: number; total: number }[]>`
        select (select coalesce(sum(applications), 0) from career.v_resume_usage)::int as known,
               (select count(*) from career.applications where merged_into_id is null and applied_at is not null)::int as total`,
    ),
  ]);
  if (!rows.ok) return <Section title="Resumes sent"><DbError what="resume usage" /></Section>;
  const data = rows.data;
  if (data.length === 0) return null;
  const top = data[0];
  const winners = data.filter((r) => r.positive > 0).map((r) => r.resume);
  const c = cov.ok ? cov.data[0] : undefined;

  return (
    <Section title="Resumes sent" aside={c ? `resume known for ${c.known} of ${c.total} applications` : undefined}>
      {top && (
        <p className="lead-line">
          {top.resume} went out most, on {top.applications} {top.applications === 1 ? "application" : "applications"}.{" "}
          {winners.length
            ? `Only ${winners.join(" and ")} ${winners.length === 1 ? "has" : "have"} led to an interview or test so far.`
            : "None has led to an interview or test yet."}
        </p>
      )}
      <div className="table-wrap stack">
        <table>
          <thead>
            <tr>
              <th>Resume</th>
              <th>File name</th>
              <th className="num">Applications</th>
              <th className="num">Interview or test</th>
              <th className="num">Rejected</th>
              <th className="num">No reply yet</th>
            </tr>
          </thead>
          <tbody>
            {data.map((r) => (
              <tr key={r.resume}>
                <td data-label="Resume" className="nowrap">{r.resume}</td>
                <td data-label="File name" className="file-name">
                  {r.file_count > 3 ? `${r.file_count} files, one per role` : r.file ? breakable(r.file) : "—"}
                </td>
                <td data-label="Applications" className="num">{r.applications}</td>
                <td data-label="Interview or test" className="num">{r.positive}</td>
                <td data-label="Rejected" className="num">{r.rejected}</td>
                <td data-label="No reply yet" className="num">{r.no_reply}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
