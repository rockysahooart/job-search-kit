import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { fmtBytes, fmtDate, fmtDateTime, humanize } from "@/lib/format";
import { DbError, Empty, PageHeader, Section, StatusBadge } from "@/components/ui";
import { ResumeUsage } from "@/components/ResumeUsage";
import { VersionHistory } from "@/components/VersionHistory";

export const dynamic = "force-dynamic";
export const metadata = { title: "Resume Versions" };

type FileInfo = { id: number; size: number; filename: string };
type Row = {
  code: string;
  strategy_family: string;
  strategy_name: string;
  name: string;
  status: string;
  figma_file_key: string | null;
  figma_page: string | null;
  approved_at: Date | null;
  version_id: string | null;
  label: string | null;
  kind: string | null;
  version_status: string | null;
  created_at: Date | null;
  files: Record<string, FileInfo> | null;
  applications: number;
};
type Iteration = Omit<Row, "version_id" | "label" | "kind" | "version_status" | "created_at" | "files" | "applications"> & {
  versions: { id: string; label: string; kind: string; status: string; created_at: Date | null; files: Record<string, FileInfo>; applications: number }[];
};

const FORMAT_ORDER = ["pdf", "docx", "txt"];

function figmaUrl(key: string) {
  return `https://www.figma.com/design/${encodeURIComponent(key)}`;
}

export default async function ResumesPage() {
  const rows = await safe(
    "resume library",
    reader()<Row[]>`
      select code, strategy_family, strategy_name, name, status::text, figma_file_key, figma_page, approved_at,
             version_id::text, label, kind, version_status::text, created_at, files, applications::int
        from career.v_resume_library
       order by strategy_family, code, version_id`,
  );

  const families = new Map<string, { name: string; iterations: Map<string, Iteration> }>();
  if (rows.ok) {
    for (const r of rows.data) {
      let fam = families.get(r.strategy_family);
      if (!fam) {
        fam = { name: r.strategy_name, iterations: new Map() };
        families.set(r.strategy_family, fam);
      }
      let it = fam.iterations.get(r.code);
      if (!it) {
        it = {
          code: r.code,
          strategy_family: r.strategy_family,
          strategy_name: r.strategy_name,
          name: r.name,
          status: r.status,
          figma_file_key: r.figma_file_key,
          figma_page: r.figma_page,
          approved_at: r.approved_at,
          versions: [],
        };
        fam.iterations.set(r.code, it);
      }
      if (r.version_id && r.label) {
        it.versions.push({
          id: r.version_id,
          label: r.label,
          kind: r.kind ?? "base",
          status: r.version_status ?? "draft_awaiting_approval",
          created_at: r.created_at,
          files: r.files ?? {},
          applications: r.applications,
        });
      }
    }
  }

  const all = rows.ok ? [...new Set(rows.data.map((r) => r.code))].length : 0;
  const approved = rows.ok ? new Set(rows.data.filter((r) => r.status === "approved").map((r) => r.code)).size : 0;
  const anyFiles = rows.ok && rows.data.some((r) => r.files && Object.keys(r.files).length > 0);

  return (
    <>
      <PageHeader
        title="Resume Versions"
        next="Use the current resume for any form. Older and tailored versions are kept here for reference."
        actions={[{ href: "/api/resume/current", label: "Download current resume", primary: true, download: true }]}
      >
        Resume versions by strategy family. Files are stored privately in your own database.
      </PageHeader>

      <VersionHistory />

      <ResumeUsage />

      {rows.ok && all > 0 && approved === 0 && (
        <div className="notice notice-warn" role="status">
          <strong>
            <span className="badge badge-warn badge-lg">Draft — awaiting approval</span>
          </strong>
          All {all} iterations are drafts. None can be attached to an application until you approve it.
        </div>
      )}
      {rows.ok && all > 0 && !anyFiles && (
        <p className="muted small">
          No exported files are stored yet. Download links appear once PDF/DOCX/TXT exports are uploaded to the database.
        </p>
      )}

      {!rows.ok ? (
        <DbError what="the resume library" />
      ) : families.size === 0 ? (
        <Empty>No resume iterations recorded yet. Give your agent your resume to add the first one.</Empty>
      ) : (
        [...families.entries()].map(([fam, f]) => (
          <Section key={fam} title={`${fam} · ${f.name}`} aside={`${f.iterations.size} ${f.iterations.size === 1 ? "iteration" : "iterations"}`}>
            <div className="table-wrap stack">
              <table>
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Name</th>
                    <th>Status</th>
                    <th>Design</th>
                    <th>Files</th>
                    <th>Versions</th>
                  </tr>
                </thead>
                <tbody>
                  {[...f.iterations.values()].map((it) => {
                    const latest = it.versions[it.versions.length - 1];
                    const files = latest ? FORMAT_ORDER.filter((k) => latest.files[k]) : [];
                    return (
                      <tr key={it.code}>
                        <td data-label="Code">
                          <strong>{it.code}</strong>
                        </td>
                        <td data-label="Name">{it.name}</td>
                        <td data-label="Status">
                          <StatusBadge status={it.status} />
                          {it.approved_at && <div className="muted small">approved {fmtDate(it.approved_at)}</div>}
                        </td>
                        <td data-label="Design">
                          {it.figma_file_key ? (
                            <a href={figmaUrl(it.figma_file_key)} target="_blank" rel="noopener noreferrer">
                              Open in Figma
                            </a>
                          ) : (
                            <span className="muted">No Figma file</span>
                          )}
                          {it.figma_page && <div className="muted small">{it.figma_page}</div>}
                        </td>
                        <td data-label="Files">
                          {files.length === 0 ? (
                            <span className="muted">None stored</span>
                          ) : (
                            <div className="row">
                              {files.map((k) => {
                                const file = latest!.files[k];
                                return (
                                  <a key={k} href={`/api/resume-files/${file.id}`} title={file.filename} download>
                                    {k.toUpperCase()} <span className="muted small">{fmtBytes(file.size)}</span>
                                  </a>
                                );
                              })}
                            </div>
                          )}
                        </td>
                        <td data-label="Versions">
                          {it.versions.length === 0 ? (
                            <span className="muted">None</span>
                          ) : (
                            <details>
                              <summary>
                                {it.versions.length} {it.versions.length === 1 ? "version" : "versions"}
                              </summary>
                              <ul className="plain small">
                                {it.versions.map((v) => (
                                  <li key={v.id}>
                                    <code>{v.label}</code> · {humanize(v.kind)} · <StatusBadge status={v.status} />
                                    <div className="muted">
                                      {fmtDateTime(v.created_at)} · used in {v.applications}{" "}
                                      {v.applications === 1 ? "application" : "applications"}
                                    </div>
                                    {FORMAT_ORDER.filter((k) => v.files[k]).map((k) => (
                                      <a key={k} href={`/api/resume-files/${v.files[k].id}`} download style={{ marginRight: 8 }}>
                                        {k.toUpperCase()}
                                      </a>
                                    ))}
                                  </li>
                                ))}
                              </ul>
                            </details>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Section>
        ))
      )}
    </>
  );
}
