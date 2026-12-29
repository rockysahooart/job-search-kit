import { PageHeader, Section } from "@/components/ui";
import { getMe, times } from "@/lib/me";
import { TZ } from "@/lib/tz";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const env = process.env.VERCEL_ENV ?? (process.env.NODE_ENV === "production" ? "local (production build)" : "local (development)");
  const open = process.env.CAREER_LOCAL === "1" && !process.env.SITE_PASSWORD_HASH;
  const me = await getMe();
  const sha = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7);

  return (
    <>
      <PageHeader title="Settings" next="Nothing to do here day to day." actions={[{ href: "/", label: "Back to Overview", primary: true }]} />

      <Section title="Access">
        <div className="card">
          <dl className="kv">
            <dt>Sign-in</dt>
            <dd>{open ? "Open on this computer only, with no password. To add one, run python3 scripts/setup.py password in a terminal." : "One password for the whole site. A correct entry keeps this device signed in for 30 days."}</dd>
            <dt>Changes</dt>
            <dd>Two checkboxes save here: interview preparation and calls made. Everything else is changed by your agent.</dd>
            <dt>Search engines</dt>
            <dd>Asked not to index the site (robots.txt and X-Robots-Tag).</dd>
          </dl>
        </div>
      </Section>

      <Section title="Deployment">
        <div className="card">
          <dl className="kv">
            <dt>Environment</dt>
            <dd>{env}</dd>
            <dt>Version</dt>
            <dd>{sha ? <code>{sha}</code> : <span className="muted">Built on this computer</span>}</dd>
          </dl>
        </div>
      </Section>

      <Section title="Your search">
        <div className="card">
          <dl className="kv">
            <dt>Looking for</dt>
            <dd>{me.titles.length > 0 ? me.titles.join(", ") : "Not set"}</dd>
            <dt>Home</dt>
            <dd>{[me.city, me.region].filter(Boolean).join(", ") || "Not set"}</dd>
            <dt>Time zone</dt>
            <dd>{TZ}</dd>
            <dt>Applying</dt>
            <dd>{me.applyMode === "submit" ? "Your agent submits applications that need no account" : "Your agent fills the form and you submit it"}</dd>
            <dt>Job feed</dt>
            <dd>{me.feedTimes.length > 0 ? `Every day at ${times(me.feedTimes)}` : "Only when you ask"}</dd>
            <dt>Gmail sync</dt>
            <dd>{me.gmailTimes.length > 0 ? `Every day at ${times(me.gmailTimes)}` : "Only when you ask"}</dd>
          </dl>
          <p className="muted small">To change any of this, tell your agent. It edits config/settings.json and applies it.</p>
        </div>
      </Section>
    </>
  );
}
