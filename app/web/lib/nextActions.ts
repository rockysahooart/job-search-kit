import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { fmtDateTime } from "@/lib/format";
import { LEVEL_SQL, type Level } from "@/lib/roleSql";

// What to do next, worked out from live data each time a page loads. Overview
// shows the first three and Insights the first six. Order is urgency: a coming
// interview, then what is waiting on the user, then what the results suggest.
// A suggestion without enough data behind it is left out.

export type Action = { text: string; why: string; href: string; link: string };

type Interview = { application_id: string; company: string; role: string | null; at: Date | null; round: number | null; prep: number; done: number };
type Row = { company: string; application_id: string };
type Replies = { can_ask: number; drafted: number; companies: string[] };
type Theme = { theme: string; change_text: string; companies: (string | null)[] };
type Age = { old_n: number; old_r: number; new_n: number; new_r: number };
type Setup = { postings: number; applications: number; approved_resume: boolean; synced_at: Date | null };

const pct = (k: number, n: number) => (n ? Math.round((k / n) * 100) : 0);

function names(list: string[]) {
  const u = [...new Set(list)].slice(0, 4);
  return u.length <= 1 ? (u[0] ?? "") : `${u.slice(0, -1).join(", ")} and ${u[u.length - 1]}`;
}

export async function getNextActions(): Promise<Action[]> {
  const sql = reader();
  const [upcoming, past, tests, replies, theme, core, levels, age, setup] = await Promise.all([
    safe(
      "upcoming interviews",
      sql<Interview[]>`
        select i.application_id::text, c.name as company, a.role_title as role, i.scheduled_at as at, i.round::int,
               jsonb_array_length(i.prep)::int as prep,
               (select count(*) from jsonb_array_elements(i.prep) p where (p ->> 'done')::boolean)::int as done
          from career.interviews i
          join career.applications a on a.id = i.application_id
          join career.companies c on c.id = a.company_id
         where a.merged_into_id is null and i.status in ('requested', 'scheduled', 'rescheduled')
           and (i.scheduled_at is null or i.scheduled_at > now())
         order by i.scheduled_at nulls last limit 4`,
    ),
    safe(
      "interviews without a result",
      sql<Row[]>`
        select c.name as company, a.id::text as application_id
          from career.interviews i
          join career.applications a on a.id = i.application_id
          join career.companies c on c.id = a.company_id
         where i.status in ('scheduled', 'rescheduled') and i.scheduled_at < now() and a.merged_into_id is null
         order by i.scheduled_at desc`,
    ),
    safe(
      "tests due",
      sql<Row[]>`
        select company, application_id::text from career.v_follow_ups_due
         where action_type = 'submit_assessment' and company is not null and application_id is not null
         order by due_on desc limit 6`,
    ),
    safe(
      "rejections to answer",
      sql<Replies[]>`
        select count(*) filter (where state = 'can_ask')::int as can_ask, count(*) filter (where state = 'drafted')::int as drafted,
               coalesce(array_agg(company order by (state = 'drafted') desc, received_at desc), '{}') as companies
          from career.v_rejection_replies
         where state = 'drafted' or (state = 'can_ask' and received_at > now() - interval '30 days')`,
    ),
    safe(
      "top feedback theme",
      sql<Theme[]>`
        select f.theme, min(f.change_text) as change_text, array_agg(distinct c.name) as companies
          from career.feedback_items f
          left join career.applications a on a.id = f.application_id
          left join career.companies c on c.id = a.company_id
         where f.kind = 'critique' and f.change_status <> 'addressed' and f.change_text is not null
         group by f.theme order by count(distinct f.gmail_message_id) desc, 1 limit 1`,
    ),
    safe("jobs to apply to", sql<{ ready: number; account_leads: number }[]>`select ready, account_leads from career.v_core_counts`),
    safe("replies by role type", sql.unsafe<Level[]>(LEVEL_SQL)),
    safe(
      "posting age",
      sql<Age[]>`
        select count(*) filter (where age_days > 30)::int as old_n,
               count(*) filter (where age_days > 30 and (rejected_at is not null or positive_at is not null))::int as old_r,
               count(*) filter (where age_days <= 2)::int as new_n,
               count(*) filter (where age_days <= 2 and (rejected_at is not null or positive_at is not null))::int as new_r
          from career.v_posting_age where applied_at <= now() - interval '4 days'`,
    ),
    safe(
      "setup progress",
      sql<Setup[]>`
        select (select count(*) from career.job_postings where not dismissed)::int as postings,
               (select count(*) from career.applications where merged_into_id is null)::int as applications,
               exists (select 1 from career.resume_versions v join career.resume_files f on f.resume_version_id = v.id
                        where v.status = 'approved') as approved_resume,
               (select max(last_success_at) from career.gmail_sync_state) as synced_at`,
    ),
  ]);

  const out: Action[] = [];

  for (const i of upcoming.ok ? upcoming.data : []) {
    const round = i.round ? `round ${i.round} ` : "";
    if (!i.at) {
      out.push({
        text: `Agree a time for the ${i.company} interview.`,
        why: `${i.role ?? "The role"}. They asked to talk and no time is saved yet.`,
        href: `/applications/${i.application_id}`,
        link: "Open the application",
      });
    } else if (i.prep === 0) {
      out.push({
        text: `Get ready for ${round}with ${i.company} on ${fmtDateTime(i.at)}.`.replace("ready for with", "ready to talk with"),
        why: `${i.role ?? "The role"}. Ask your agent to prepare this interview and the steps will appear here.`,
        href: `/applications/${i.application_id}`,
        link: "Open the application",
      });
    } else if (i.done < i.prep) {
      out.push({
        text: `Finish preparing for ${i.company} on ${fmtDateTime(i.at)}.`,
        why: `${i.done} of ${i.prep} steps done. ${i.role ?? ""}`.trim(),
        href: `/applications/${i.application_id}`,
        link: "Open the application",
      });
    }
  }

  const done = past.ok ? past.data : [];
  if (done.length > 0) {
    const who = [...new Set(done.map((d) => d.company))];
    out.push({
      text: `Record how the ${names(who)} interview${who.length === 1 ? "" : "s"} went.`,
      why: "The date has passed and no result is saved. If you haven’t sent a thank-you note, send it today.",
      href: `/applications/${done[0].application_id}`,
      link: `Open ${done[0].company}`,
    });
  }

  const due = tests.ok ? tests.data : [];
  if (due.length > 0) {
    out.push({
      text: `Answer ${names(due.map((d) => d.company))}.`,
      why: `${due.length === 1 ? "This company has" : "These companies have"} asked for a test or written answers.`,
      href: `/applications/${due[0].application_id}`,
      link: `Open ${due[0].company}`,
    });
  }

  const r = replies.ok ? replies.data[0] : undefined;
  if (r && r.drafted > 0) {
    out.push({
      text: `Read ${r.drafted === 1 ? "the reply" : `the ${r.drafted} replies`} drafted to ${names(r.companies.slice(0, r.drafted))}.`,
      why: "You were rejected, and this address takes replies. Nothing is sent until you say yes.",
      href: "/insights#replies",
      link: r.drafted === 1 ? "Read the draft" : "Read the drafts",
    });
  } else if (r && r.can_ask > 0) {
    out.push({
      text: `Ask ${names(r.companies)} why you were rejected.`,
      why: `${r.can_ask === 1 ? "This rejection" : `These ${r.can_ask} rejections`} came from an address that takes replies. Your agent can draft the email.`,
      href: "/insights#replies",
      link: "See who you can ask",
    });
  }

  const s = setup.ok ? setup.data[0] : undefined;
  if (s && !s.approved_resume) {
    out.push({
      text: "Add your resume and approve it.",
      why: "Give your agent the file. Nothing is attached to an application until you approve it.",
      href: "/resumes",
      link: "Open Resume Versions",
    });
  }
  if (s && (!s.synced_at || Date.now() - new Date(s.synced_at).getTime() > 3 * 86_400_000)) {
    out.push({
      text: "Ask your agent to sync Gmail.",
      why: s.synced_at ? `The last sync was ${fmtDateTime(s.synced_at)}, so newer replies are missing here.` : "Confirmations, interviews and rejections appear after the first sync.",
      href: "/integrations",
      link: "See the sync history",
    });
  }
  if (s && s.postings === 0) {
    out.push({
      text: "Ask your agent to refresh the job feed.",
      why: "The first run reads several hundred public job boards and takes about 15 minutes. Matches appear here as it finds them.",
      href: "/jobs",
      link: "Open the Job Feed",
    });
  }

  const t = theme.ok ? theme.data[0] : undefined;
  if (t) {
    const from = t.companies.filter(Boolean).join(", ");
    out.push({
      text: `${t.change_text}.`,
      why: `Written feedback${from ? ` from ${from}` : ""} on ${t.theme.toLowerCase()}.`,
      href: "/insights#feedback",
      link: "See the feedback",
    });
  }

  const c = core.ok ? core.data[0] : undefined;
  if (c && c.ready > 0) {
    out.push({
      text: `Ask your agent to apply to the ${c.ready} open job${c.ready === 1 ? "" : "s"} that need${c.ready === 1 ? "s" : ""} no account.`,
      why: "They fit your search and you haven’t applied to these companies.",
      href: "/jobs?no_account=1&hide_applied=1",
      link: "See the jobs",
    });
  }
  if (c && c.account_leads > 0) {
    out.push({
      text: `Finish ${c.account_leads === 1 ? "the application that needs" : `the ${c.account_leads} applications that need`} an account.`,
      why: "Your agent can’t sign in or create accounts, so these are yours.",
      href: "/account-leads",
      link: "Open the list",
    });
  }

  const mid = levels.ok ? levels.data.find((l) => l.grp === "mid target") : undefined;
  const senior = levels.ok ? levels.data.find((l) => l.grp === "senior target") : undefined;
  if (mid && senior && mid.n >= 20 && senior.n >= 20 && mid.positive / mid.n > senior.positive / senior.n) {
    out.push({
      text: "Put mid-level roles first, and choose senior roles that closely match your work.",
      why: `Mid-level: ${mid.positive} of ${mid.n} reached a conversation. Senior: ${senior.positive} of ${senior.n}.`,
      href: "/analytics",
      link: "See results by level",
    });
  }

  const g = age.ok ? age.data[0] : undefined;
  if (g && g.old_n >= 10 && g.new_n >= 10) {
    const [o, n] = [pct(g.old_r, g.old_n), pct(g.new_r, g.new_n)];
    out.push({
      text: o >= n ? "Keep applying to postings that are over a month old." : "Apply to new postings within two days.",
      why: `${o}% of postings over a month old answered, against ${n}% of postings under two days old.`,
      href: "/analytics",
      link: "See posting age",
    });
  }
  return out;
}
