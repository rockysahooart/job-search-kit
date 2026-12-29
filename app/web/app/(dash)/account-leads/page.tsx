import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";
import { fmtRelative } from "@/lib/format";
import { DbError, Empty, ExternalLink, PageHeader, Section } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Account Needed" };

// Jobs worth applying to whose form needs an account, or something else only the
// user can do. The agent applies to the rest and logs these here.
type Lead = {
  id: string;
  company: string;
  title: string;
  location: string | null;
  url: string | null;
  fit_score: string | null;
  posted_at: Date | null;
  discovered_at: Date;
  recommended_resume: string | null;
  lead_note: string | null;
};

const PLATFORM: [RegExp, string][] = [
  [/myworkdayjobs\.com|workday\.com/, "Workday"],
  [/icims\.com/, "iCIMS"],
  [/taleo\.net/, "Taleo"],
  [/successfactors|sapsf/, "SuccessFactors"],
  [/paycomonline/, "Paycom"],
  [/oraclecloud\.com/, "Oracle"],
  [/adp\.com/, "ADP"],
  [/ultipro\.com|ukg\.net/, "UKG"],
  [/greenhouse\.io|gh_jid=/, "Greenhouse"],
  [/lever\.co/, "Lever"],
  [/ashbyhq\.com/, "Ashby"],
  [/workable\.com/, "Workable"],
];
const platform = (url: string | null) => PLATFORM.find(([re]) => re.test(url ?? ""))?.[1] ?? "Company site";

export default async function AccountLeadsPage() {
  const leads = await safe(
    "account-needed leads",
    reader()<Lead[]>`
      select id::text, company, title, location, url, fit_score::text, posted_at, discovered_at, recommended_resume, lead_note
        from career.v_apply_list
       where route = 'account' or lead_note is not null
       order by priority nulls last, fit_score desc nulls last, posted_at desc nulls last`,
  );
  return (
    <>
      <PageHeader title="Account Needed" next="Open the top one, sign in or create the account, and finish the form yourself. Then tell your agent.">
        Jobs that fit you, where the form needs an account or something only you can do. Your agent applies to the others.
      </PageHeader>
      <Section title="Yours to finish" aside={leads.ok ? `${leads.data.length} open, best fit first` : undefined}>
        {!leads.ok ? (
          <DbError what="account-needed leads" />
        ) : leads.data.length === 0 ? (
          <Empty>None right now. Your agent logs a job here when its form needs an account.</Empty>
        ) : (
          <div className="table-wrap stack">
            <table>
              <thead>
                <tr>
                  <th>Role</th>
                  <th>Form</th>
                  <th>Resume to use</th>
                  <th>Posted</th>
                </tr>
              </thead>
              <tbody>
                {leads.data.map((l) => (
                  <tr key={l.id}>
                    <td data-label="Role" className="wide-col">
                      <strong>{l.company}</strong>
                      <div>
                        <ExternalLink href={l.url}>{l.title}</ExternalLink>
                      </div>
                      <div className="muted">{[l.location, l.fit_score ? `fit ${l.fit_score}` : null].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td data-label="Form" className="wide-col">
                      {platform(l.url)}
                      <div className="muted">{l.lead_note ?? "Needs an account"}</div>
                    </td>
                    <td data-label="Resume to use">{l.recommended_resume ?? <span className="muted nowrap">Current resume</span>}</td>
                    <td data-label="Posted" className="nowrap muted">{fmtRelative(l.posted_at ?? l.discovered_at)}</td>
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
