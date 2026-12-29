import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { fmtDate } from "@/lib/format";
import { DbError, Section, StatusBadge } from "@/components/ui";

// Every resume version, newest first: what it came from, what changed, where it went
// and what came back. A version is never overwritten, so each file is the one sent.
type Version = {
  id: string;
  label: string;
  status: string;
  parent: string | null;
  change_note: string | null;
  made_for_company: string | null;
  created_at: Date;
  sent: number;
  conversations: number;
  rejected: number;
  files: Record<string, number>;
};

export async function VersionHistory() {
  const res = await safe(
    "version history",
    reader()<Version[]>`
      select id::text, label, status, parent, change_note, made_for_company, created_at, sent, conversations, rejected, files
        from career.v_resume_versions order by id desc limit 100`,
  );
  if (!res.ok) return <DbError what="version history" />;
  if (res.data.length === 0) return null;
  return (
    <Section title="Version history" aside="newest first; a version is never overwritten">
      <div className="table-wrap stack">
        <table>
          <thead>
            <tr>
              <th>Version</th>
              <th>What changed</th>
              <th className="num">Sent</th>
              <th className="num">Conversations</th>
              <th className="num">Rejected</th>
              <th>File</th>
            </tr>
          </thead>
          <tbody>
            {res.data.map((v) => (
              <tr key={v.id}>
                <td data-label="Version">
                  <strong>{v.label}</strong> <StatusBadge status={v.status} />
                  <div className="muted nowrap">{fmtDate(v.created_at)}</div>
                  {v.parent ? <div className="muted nowrap">From {v.parent}</div> : null}
                </td>
                <td data-label="What changed" className="wide-col">
                  {v.change_note ?? <span className="muted">{v.parent ? "Not noted" : "First version"}</span>}
                  {v.made_for_company ? <div className="muted">For {v.made_for_company}</div> : null}
                </td>
                <td data-label="Sent" className="num">{v.sent}</td>
                <td data-label="Conversations" className="num">{v.conversations}</td>
                <td data-label="Rejected" className="num">{v.rejected}</td>
                <td data-label="File">
                  {v.files.pdf ? (
                    <a href={`/api/resume-files/${v.files.pdf}`} download>
                      PDF
                    </a>
                  ) : (
                    <span className="muted">None stored</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
