import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { DbError, Empty, Section } from "@/components/ui";

type Feedback = {
  theme: string;
  area: string | null;
  kind: "critique" | "strength";
  phrases: string[];
  companies: string[];
  emails: number;
  change_text: string | null;
  change_status: "planned" | "in_progress" | "addressed";
};

const STATUS: Record<Feedback["change_status"], string> = {
  addressed: "Done",
  in_progress: "In progress",
  planned: "Planned",
};

const FEEDBACK_SQL = `
  select theme, kind, min(f.area) as area,
         array_agg(distinct phrase) as phrases,
         array_agg(distinct c.name) as companies,
         count(distinct f.gmail_message_id)::int as emails,
         min(change_text) as change_text,
         min(change_status) as change_status
    from career.feedback_items f
    left join career.applications a on a.id = f.application_id
    left join career.companies c on c.id = a.company_id
   group by theme, kind
   order by kind, case min(change_status) when 'planned' then 0 when 'in_progress' then 1 else 2 end, theme`;

// Feedback received from people, grouped by theme, next to the change it drives.
export async function FeedbackThemes() {
  const res = await safe("feedback", reader().unsafe<Feedback[]>(FEEDBACK_SQL));
  const rows = res.ok ? res.data : [];
  const critiques = rows.filter((r) => r.kind === "critique");
  const strengths = rows.filter((r) => r.kind === "strength");
  const list = (items: Feedback[]) => (
    <ul className="feedback">
      {items.map((r) => (
        <li key={r.theme}>
          <span className="fb-theme">{r.theme}{r.area && r.area !== "other" ? <span className="muted"> · {r.area}</span> : null}</span>
          <span className={`fb-status fb-${r.change_status}`}>{STATUS[r.change_status]}</span>
          <span className="fb-said">
            {r.phrases.map((p) => `“${p}”`).join(", ")} · {r.companies.filter(Boolean).join(", ")}, {r.emails} {r.emails === 1 ? "email" : "emails"}
          </span>
          {r.change_text && <span className="fb-change">{r.change_text}</span>}
        </li>
      ))}
    </ul>
  );
  return (
    <Section title="Feedback received → what's being changed" aside="replies from people, not automated rejections">
      {!res.ok ? (
        <DbError what="feedback" />
      ) : rows.length === 0 ? (
        <Empty>No written feedback yet.</Empty>
      ) : (
        <>
          {critiques.length > 0 && list(critiques)}
          {strengths.length > 0 && (
            <>
              <h3 className="why-head">Strengths employers named</h3>
              {list(strengths)}
            </>
          )}
        </>
      )}
    </Section>
  );
}
