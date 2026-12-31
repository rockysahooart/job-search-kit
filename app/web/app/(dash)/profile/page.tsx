import { reader } from "@/lib/db";
import { CopyButton } from "@/components/CopyField";
import { safe } from "@/lib/safe";
import { fmtDateTime, humanize } from "@/lib/format";
import {
  DbError,
  Empty,
  ExternalLink,
  NotImplemented,
  PageHeader,
  Section,
  SourceRef,
  StatusBadge,
  VerificationTag,
} from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Candidate Profile" };

type Profile = {
  full_name: string;
  preferred_name: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  linkedin_url: string | null;
  portfolio_url: string | null;
  work_authorization: string | null;
  requires_sponsorship: boolean | null;
  willing_to_relocate: boolean | null;
  work_modes: string[];
  desired_titles: string[];
  salary_expectation: string | null;
  earliest_start: string | null;
  source_ref: string;
  verification: string;
  updated_at: Date;
};
type Experience = {
  id: string;
  kind: string;
  title: string;
  organization: string;
  client: string | null;
  location: string | null;
  start_label: string;
  end_label: string;
  employment_type: string | null;
  description: string | null;
  bullets: { id?: string; text: string }[] | null;
  source_ref: string;
  verification: string;
};
type Education = {
  id: string;
  institution: string | null;
  degree: string;
  field: string | null;
  location: string | null;
  start_label: string | null;
  end_label: string | null;
  source_ref: string;
  verification: string;
};
type Cert = {
  id: string;
  name: string;
  issuer: string | null;
  start_label: string | null;
  end_label: string | null;
  in_progress: boolean;
  source_ref: string;
  verification: string;
};
type Skill = { key: string; category: string; items: string[]; source_ref: string };
type Answer = {
  id: string;
  question_key: string;
  question_examples: string[];
  answer_text: string | null;
  answer_options: Record<string, unknown> | null;
  status: string;
  sensitive: boolean;
  human_only: boolean;
  approved_at: Date | null;
  notes: string | null;
};

function yesNo(v: boolean | null) {
  return v == null ? <span className="muted">Not stated — ask</span> : v ? "Yes" : "No";
}
function orAsk(v: string | null) {
  return v ?? <span className="muted">Not stated — ask</span>;
}

export default async function ProfilePage() {
  const sql = reader();
  const [profile, exp, edu, certs, skills, answers] = await Promise.all([
    safe(
      "profile",
      sql<Profile[]>`
        select full_name, preferred_name, email, phone, city, state, country, linkedin_url, portfolio_url,
               work_authorization, requires_sponsorship, willing_to_relocate, work_modes, desired_titles,
               salary_expectation, earliest_start, source_ref, verification::text, updated_at
          from career.candidate_profile where id = 1`,
    ),
    safe(
      "experience",
      sql<Experience[]>`
        select id::text, kind, title, organization, client, location,
               to_char(start_month, case when 'start' = any(year_only) then 'YYYY' else 'Mon YYYY' end) as start_label,
               coalesce(to_char(end_month, case when 'end' = any(year_only) then 'YYYY' else 'Mon YYYY' end), 'Present') as end_label,
               employment_type, description, bullets, source_ref, verification::text
          from career.profile_experience
         order by sort_order, start_month desc`,
    ),
    safe(
      "education",
      sql<Education[]>`
        select id::text, institution, degree, field, location,
               to_char(start_month, case when 'start' = any(year_only) then 'YYYY' else 'Mon YYYY' end) as start_label, to_char(end_month, case when 'end' = any(year_only) then 'YYYY' else 'Mon YYYY' end) as end_label,
               source_ref, verification::text
          from career.profile_education order by end_month desc nulls first`,
    ),
    safe(
      "certifications",
      sql<Cert[]>`
        select id::text, name, issuer, to_char(start_month, case when 'start' = any(year_only) then 'YYYY' else 'Mon YYYY' end) as start_label,
               to_char(end_month, case when 'end' = any(year_only) then 'YYYY' else 'Mon YYYY' end) as end_label, in_progress, source_ref, verification::text
          from career.profile_certifications order by in_progress desc, end_month desc nulls first`,
    ),
    safe("skills", sql<Skill[]>`select key, category, items, source_ref from career.profile_skills order by category`),
    safe(
      "answers",
      sql<Answer[]>`
        select id::text, question_key, question_examples, answer_text, answer_options, status, sensitive, human_only,
               approved_at, notes
          from career.approved_answers
         order by sensitive, human_only, question_key`,
    ),
  ]);

  const p = profile.ok ? profile.data[0] : undefined;

  return (
    <>
      <PageHeader
        title="Candidate Profile"
        next="Copy answers straight into application forms with the Copy buttons."
        actions={[{ href: "/api/resume/current", label: "Download resume", download: true }]}
      >
        The structured facts application forms are filled from, taken from your resume and what you told your agent.
      </PageHeader>

      <NotImplemented title="Editing">
        This page is read-only. To change something, tell your agent.
      </NotImplemented>

      <Section title="Basics">
        {!profile.ok ? (
          <DbError what="the profile" />
        ) : !p ? (
          <Empty>No profile yet. Your agent fills it in from your resume and what you tell it.</Empty>
        ) : (
          <div className="card">
            <div className="row" style={{ marginBottom: 8 }}>
              <VerificationTag v={p.verification} />
              <SourceRef sourceRef={p.source_ref} />
              <span className="muted small">updated {fmtDateTime(p.updated_at)}</span>
            </div>
            <dl className="kv">
              <dt>Name</dt>
              <dd>
                {p.full_name} <CopyButton compact label="Name" value={p.full_name} />
                {p.preferred_name && <span className="muted"> (goes by {p.preferred_name})</span>}
              </dd>
              <dt>Email</dt>
              <dd>{p.email ?? "—"} {p.email && <CopyButton compact label="Email" value={p.email} />}</dd>
              <dt>Phone</dt>
              <dd>{p.phone ?? "—"} {p.phone && <CopyButton compact label="Phone" value={p.phone} />}</dd>
              <dt>Location</dt>
              <dd>{[p.city, p.state, p.country].filter(Boolean).join(", ") || "—"}</dd>
              <dt>LinkedIn</dt>
              <dd>{p.linkedin_url ? <><ExternalLink href={p.linkedin_url}>{p.linkedin_url}</ExternalLink> <CopyButton compact label="LinkedIn" value={p.linkedin_url} /></> : "—"}</dd>
              <dt>Portfolio</dt>
              <dd>{p.portfolio_url ? <><ExternalLink href={p.portfolio_url}>{p.portfolio_url}</ExternalLink> <CopyButton compact label="Portfolio" value={p.portfolio_url} /></> : "—"}</dd>
              <dt>Work authorization</dt>
              <dd>{orAsk(p.work_authorization)}</dd>
              <dt>Needs sponsorship</dt>
              <dd>{yesNo(p.requires_sponsorship)}</dd>
              <dt>Willing to relocate</dt>
              <dd>{yesNo(p.willing_to_relocate)}</dd>
              <dt>Work modes</dt>
              <dd>{p.work_modes.length ? p.work_modes.map((m) => humanize(m)).join(", ") : "—"}</dd>
              <dt>Target titles</dt>
              <dd>{p.desired_titles.length ? p.desired_titles.join(" · ") : "—"}</dd>
              <dt>Salary expectation</dt>
              <dd>{orAsk(p.salary_expectation)}</dd>
              <dt>Earliest start</dt>
              <dd>{orAsk(p.earliest_start)}</dd>
            </dl>
          </div>
        )}
      </Section>

      <Section title="Experience">
        {!exp.ok ? (
          <DbError what="experience" />
        ) : exp.data.length === 0 ? (
          <Empty>No experience rows yet.</Empty>
        ) : (
          exp.data.map((e) => (
            <div className="card" key={e.id}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <h3>
                  {e.title} · {e.organization}
                </h3>
                <span className="muted nowrap">
                  {e.start_label} – {e.end_label}
                </span>
              </div>
              <div className="row muted small">
                {e.client && <span>Client: {e.client}</span>}
                {e.location && <span>{e.location}</span>}
                <span>{e.employment_type ?? humanize(e.kind)}</span>
                <VerificationTag v={e.verification} />
              </div>
              {e.description && <p style={{ marginTop: 6 }}>{e.description}</p>}
              {e.bullets && e.bullets.length > 0 && (
                <ul className="plain">
                  {e.bullets.map((b, i) => (
                    <li key={b.id ?? i}>{b.text}</li>
                  ))}
                </ul>
              )}
            </div>
          ))
        )}
      </Section>

      <div className="grid grid-2">
        <Section title="Education">
          {!edu.ok ? (
            <DbError what="education" />
          ) : edu.data.length === 0 ? (
            <Empty>No education rows yet.</Empty>
          ) : (
            edu.data.map((e) => (
              <div className="card" key={e.id}>
                <h3>{e.institution ?? e.degree}</h3>
                {(e.institution || e.field) && <div>{[e.institution && e.degree, e.field].filter(Boolean).join(", ")}</div>}
                <div className="row muted small">
                  {(e.start_label || e.end_label) && (
                    <span>
                      {e.start_label ? `${e.start_label} – ${e.end_label ?? "Present"}` : e.end_label}
                    </span>
                  )}
                  {e.location && <span>{e.location}</span>}
                  <VerificationTag v={e.verification} />
                </div>
              </div>
            ))
          )}
        </Section>

        <Section title="Certifications">
          {!certs.ok ? (
            <DbError what="certifications" />
          ) : certs.data.length === 0 ? (
            <Empty>No certifications yet.</Empty>
          ) : (
            certs.data.map((c) => (
              <div className="card" key={c.id}>
                <h3>{c.name}</h3>
                <div className="row muted small">
                  {c.issuer && <span>{c.issuer}</span>}
                  <span>
                    {c.in_progress
                      ? `In progress${c.start_label ? ` since ${c.start_label}` : ""}`
                      : [c.start_label, c.end_label].filter(Boolean).join(" – ") || "—"}
                  </span>
                  <VerificationTag v={c.verification} />
                </div>
              </div>
            ))
          )}
        </Section>
      </div>

      <Section title="Skills">
        {!skills.ok ? (
          <DbError what="skills" />
        ) : skills.data.length === 0 ? (
          <Empty>No skills yet.</Empty>
        ) : (
          <div className="card">
            <ul className="stack-list">
              {skills.data.map((s) => (
                <li key={s.key}>
                  <strong>{s.category}</strong>
                  <ul className="chips">
                    {s.items.map((it) => (
                      <li key={it}>{it}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Section>

      <Section title="Application answers" aside="Only approved answers are filled automatically">
        <div className="notice">
          <p>
            Sensitive questions (EEO, gender, race and ethnicity, disability, veteran status, legal attestations,
            background-check consent, non-competes) are <strong>always left for you</strong>, even if an answer is stored.
          </p>
        </div>
        {!answers.ok ? (
          <DbError what="answers" />
        ) : answers.data.length === 0 ? (
          <Empty>No reusable answers yet.</Empty>
        ) : (
          <div className="table-wrap stack">
            <table>
              <thead>
                <tr>
                  <th>Question</th>
                  <th>Answer</th>
                  <th>Status</th>
                  <th>Handling</th>
                </tr>
              </thead>
              <tbody>
                {answers.data.map((a) => (
                  <tr key={a.id}>
                    <td data-label="Question">
                      <strong>{humanize(a.question_key)}</strong>
                      {a.question_examples.length > 0 && (
                        <div className="muted small">e.g. “{a.question_examples[0]}”</div>
                      )}
                    </td>
                    <td data-label="Answer">
                      {a.answer_text ? (
                        a.answer_text
                      ) : a.answer_options ? (
                        <code>{JSON.stringify(a.answer_options)}</code>
                      ) : (
                        <span className="muted">No answer stored</span>
                      )}
                      {a.notes && <div className="muted small">{a.notes}</div>}
                    </td>
                    <td data-label="Status">
                      <StatusBadge status={a.status} />
                      {a.approved_at && <div className="muted small">{fmtDateTime(a.approved_at)}</div>}
                    </td>
                    <td data-label="Handling">
                      {a.sensitive ? (
                        <span className="badge badge-bad">Sensitive — you answer</span>
                      ) : a.human_only ? (
                        <span className="badge badge-warn">You answer</span>
                      ) : a.status === "approved" ? (
                        <span className="badge badge-good">Auto-fill</span>
                      ) : (
                        <span className="badge badge-neutral">Not filled until approved</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </>
  );
}
