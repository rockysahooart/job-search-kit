import Link from "next/link";
import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { fmtCalendarDate } from "@/lib/format";
import { DbError, Empty, Section } from "@/components/ui";
import { CopyButton } from "@/components/CopyField";

type Row = {
  id: string;
  company: string;
  role: string | null;
  received: string;
  address: string | null;
  kind: "direct" | "shared" | "none";
  state: "can_ask" | "drafted" | "asked" | "answered";
  message: string | null;
};
type Left = { n: number };

const STATE: Record<Row["state"], string> = {
  drafted: "Draft, not sent",
  can_ask: "You can ask",
  asked: "Asked, no answer yet",
  answered: "They answered",
};

// Rejections that came from an address that takes replies (career.v_rejection_replies).
// The agent writes the drafts and sends one only after the user approves it.
export async function RejectionReplies() {
  const sql = reader();
  const [res, left] = await Promise.all([
    safe(
      "rejections to answer",
      sql<Row[]>`
        select application_id::text as id, company, role, received_at::date::text as received, reply_address as address,
               address_kind as kind, state, message_text as message
          from career.v_rejection_replies
         where state in ('drafted', 'asked', 'answered') or (state = 'can_ask' and received_at > now() - interval '30 days')
         order by array_position(array['drafted', 'answered', 'can_ask', 'asked'], state), address_kind, received_at desc
         limit 30`,
    ),
    safe("rejections nobody would read a reply to", sql<Left[]>`select count(*)::int as n from career.v_rejection_replies where state = 'cannot_reply'`),
  ]);
  const cannot = left.ok ? left.data[0]?.n ?? 0 : 0;
  return (
    <Section title="Rejections you can reply to" aside="ask what would have made it stronger">
      {!res.ok ? (
        <DbError what="rejections to answer" />
      ) : res.data.length === 0 ? (
        <Empty>No rejection has come from an address that takes replies.</Empty>
      ) : (
        <div className="table-wrap stack">
          <table>
            <thead>
              <tr>
                <th>Company and role</th>
                <th>Reply goes to</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {res.data.map((r) => (
                <tr key={r.id}>
                  <td data-label="Company and role">
                    <Link href={`/applications/${r.id}`}>{r.company}</Link>
                    <div className="small">{r.role ?? "Role not named"} · {fmtCalendarDate(r.received)}</div>
                  </td>
                  <td data-label="Reply goes to">
                    {r.address}
                    <div className="small">{r.kind === "shared" ? "Team inbox" : "Direct address"}</div>
                  </td>
                  <td data-label="Status">
                    {r.message ? (
                      <details className="outreach-msg">
                        <summary>{STATE[r.state]}</summary>
                        <div className="outreach-body">
                          <p className="outreach-text">{r.message}</p>
                          {r.state === "drafted" ? <CopyButton value={r.message} label="Copy message" compact /> : null}
                        </div>
                      </details>
                    ) : (
                      STATE[r.state]
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {cannot > 0 && (
        <p className="lead-line">
          {cannot} other {cannot === 1 ? "rejection" : "rejections"} came from an address that doesn’t take replies.
        </p>
      )}
    </Section>
  );
}
