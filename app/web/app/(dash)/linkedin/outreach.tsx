import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { fmtCalendarDate } from "@/lib/format";
import { DbError, Empty, ExternalLink, Section, Stat } from "@/components/ui";
import { CopyButton } from "@/components/CopyField";

type Row = {
  id: string;
  channel: string;
  organization: string;
  recipient_name: string;
  recipient_role: string | null;
  contact: string;
  opportunity: string | null;
  subject: string | null;
  message_text: string | null;
  sent_on: string;
  status: string;
  replied_on: string | null;
  reply_note: string | null;
};

const CHANNEL: Record<string, string> = {
  email: "Email",
  linkedin_inmail: "LinkedIn InMail",
  linkedin_connect: "LinkedIn connection note",
  linkedin_dm: "LinkedIn message",
};
const STATUS: Record<string, string> = {
  sent: "Sent",
  pending: "Invite pending",
  replied: "Replied",
  auto_reply: "Auto-reply",
  call_booked: "Call booked",
  no_reply: "No reply",
  bounced: "Bounced",
};

// Messages sent to recruiters, design leads and studios (career.outreach), newest first.
export async function MessagesSent() {
  const res = await safe(
    "outreach",
    reader()<Row[]>`
      select id::text, channel, organization, recipient_name, recipient_role, contact, opportunity, subject,
             message_text, sent_on, status, replied_on, reply_note
        from career.outreach
       where status not in ('draft', 'discarded')
       order by sent_on desc, id desc`,
  );
  if (!res.ok) return <Section title="Messages sent"><DbError what="messages sent" /></Section>;
  const rows = res.data;
  const replied = rows.filter((r) => r.status === "replied" || r.status === "call_booked").length;
  const calls = rows.filter((r) => r.status === "call_booked").length;
  return (
    <Section title="Messages sent" aside={`${rows.length} people, newest first`}>
      <div className="stats">
        <Stat tone="orange" label="Sent" value={rows.length} hint="emails and LinkedIn messages" />
        <Stat tone="green" label="Replied" value={replied} hint="a person wrote back" />
        <Stat tone="purple" label="Calls booked" value={calls} />
      </div>
      {rows.length === 0 ? (
        <Empty>No messages logged yet.</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table fit-table">
            <thead>
              <tr>
                <th>Person</th>
                <th>Organization</th>
                <th>Channel</th>
                <th>Sent</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <details className="outreach-msg">
                      <summary>
                        <strong>{r.recipient_name}</strong>
                        {r.recipient_role ? <span className="small muted"> {r.recipient_role}</span> : null}
                      </summary>
                      <div className="outreach-body">
                        <p className="small">
                          {r.contact.startsWith("http") ? <ExternalLink href={r.contact}>Profile</ExternalLink> : r.contact}
                          {r.opportunity ? ` · ${r.opportunity}` : ""}
                        </p>
                        {r.subject && r.channel === "email" ? <p className="small"><strong>Subject:</strong> {r.subject}</p> : null}
                        {r.message_text ? (
                          <p className="outreach-text">{r.message_text}</p>
                        ) : (
                          <p className="small muted">Message text was not saved for this one.</p>
                        )}
                        {r.reply_note ? <p className="small"><strong>Reply:</strong> {r.reply_note}</p> : null}
                      </div>
                    </details>
                  </td>
                  <td>{r.organization}</td>
                  <td>{CHANNEL[r.channel] ?? r.channel}</td>
                  <td>{fmtCalendarDate(r.sent_on)}</td>
                  <td>
                    {STATUS[r.status] ?? r.status}
                    {r.replied_on ? <div className="small muted">{fmtCalendarDate(r.replied_on)}</div> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

type Draft = {
  id: string;
  channel: string;
  organization: string;
  opportunity: string | null;
  recipient_name: string;
  recipient_role: string | null;
  contact: string;
  connection_degree: string | null;
  posted_about_role: boolean | null;
  role_post_url: string | null;
  message_text: string | null;
};

// LinkedIn messages written and logged but not sent. Nothing here has gone out.
export async function DraftsToSend() {
  const res = await safe(
    "outreach drafts",
    reader()<Draft[]>`
      select id::text, channel, organization, opportunity, recipient_name, recipient_role, contact,
             connection_degree, posted_about_role, role_post_url, message_text
        from career.outreach
       where status = 'draft' and organization <> 'Zz Test Co' and found_via is distinct from 'rejection email'
       order by organization, id`,
  );
  if (!res.ok) return <Section title="Drafts to send"><DbError what="outreach drafts" /></Section>;
  const rows = res.data;
  const companies = new Set(rows.map((r) => r.organization)).size;
  const posted = rows.filter((r) => r.posted_about_role).length;
  return (
    <Section title="Drafts to send" aside={`${rows.length} people at ${companies} companies, none sent`}>
      {rows.length === 0 ? (
        <Empty>No drafts logged.</Empty>
      ) : (
        <>
          {posted > 0 && (
            <p className="lead-line">
              {posted} of these people posted about the role I applied for.
            </p>
          )}
          <div className="table-wrap stack">
            <table className="fit-table">
              <colgroup>
                <col style={{ width: "13%" }} />
                <col style={{ width: "15%" }} />
                <col style={{ width: "14%" }} />
                <col style={{ width: "9%" }} />
                <col style={{ width: "15%" }} />
                <col style={{ width: "34%" }} />
              </colgroup>
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Person</th>
                  <th>Role applied</th>
                  <th>Connection</th>
                  <th>Posted about role</th>
                  <th>Message</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td data-label="Company">{r.organization}</td>
                    <td data-label="Person">
                      {r.contact.startsWith("http") ? (
                        <ExternalLink href={r.contact}>{r.recipient_name}</ExternalLink>
                      ) : (
                        r.recipient_name
                      )}
                      {r.recipient_role ? <div className="muted">{r.recipient_role}</div> : null}
                    </td>
                    <td data-label="Role applied">{r.opportunity ?? "—"}</td>
                    <td data-label="Connection">{r.connection_degree ?? "—"}</td>
                    <td data-label="Posted about role">
                      {r.posted_about_role ? (
                        r.role_post_url ? <ExternalLink href={r.role_post_url}>Yes, see post</ExternalLink> : "Yes"
                      ) : r.posted_about_role === false ? (
                        "No"
                      ) : (
                        "—"
                      )}
                    </td>
                    <td data-label="Message">
                      {r.message_text ? (
                        <details className="outreach-msg">
                          <summary>{CHANNEL[r.channel] ?? r.channel}</summary>
                          <div className="outreach-body">
                            <p className="outreach-text">{r.message_text}</p>
                            <CopyButton value={r.message_text} label="Copy message" compact />
                          </div>
                        </details>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Section>
  );
}
