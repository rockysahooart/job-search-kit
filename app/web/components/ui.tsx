import type { ReactNode } from "react";
import Link from "next/link";
import { gmailHref, humanize, safeHref } from "@/lib/format";

export type GuideAction = { href: string; label: string; primary?: boolean; download?: boolean };

// next/actions are accepted but no longer shown.
export function PageHeader({
  title,
  children,
  next,
  actions,
}: {
  title: string;
  children?: ReactNode;
  next?: ReactNode;
  actions?: GuideAction[];
}) {
  return (
    <header className="page-header">
      <h1>{title}</h1>
      {children && <div className="page-lede">{children}</div>}
    </header>
  );
}

export function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="section">
      <div className="section-head">
        <h2>{title}</h2>
        {aside && <div className="section-aside">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

// Verified / inferred / unknown provenance tag. Every fact row carries one.
export function VerificationTag({ v }: { v: string | null | undefined }) {
  const value = v ?? "unknown";
  const title =
    value === "verified"
      ? "Stated in a cited source"
      : value === "inferred"
        ? "Derived by a rule or model; may be wrong"
        : "Not known";
  return (
    <span className={`tag tag-${value}`} title={title}>
      {value}
    </span>
  );
}

// "View in Gmail" when the source is a synced message, otherwise the raw citation.
export function SourceRef({ sourceRef, viewUrl }: { sourceRef?: string | null; viewUrl?: string | null }) {
  const gmail = gmailHref(viewUrl);
  return (
    <span className="source">
      {gmail && (
        <a href={gmail} target="_blank" rel="noopener noreferrer">
          View in Gmail
        </a>
      )}
      {!gmail && sourceRef && <code title="Source reference">{sourceRef}</code>}
    </span>
  );
}

const STATUS_TONE: Record<string, string> = {
  researching: "neutral",
  started: "neutral",
  selected: "neutral",
  applied: "info",
  duplicate_checked: "info",
  resume_selected: "info",
  materials_ready: "info",
  in_browser: "info",
  recruiter_screen: "progress",
  assessment: "progress",
  interviewing: "progress",
  awaiting_review: "warn",
  scheduled: "progress",
  requested: "progress",
  offer: "good",
  accepted: "good",
  approved: "good",
  submitted: "good",
  succeeded: "good",
  completed: "good",
  rejected: "bad",
  failed: "bad",
  blocked: "bad",
  withdrawn: "neutral",
  abandoned: "neutral",
  retired: "neutral",
  cancelled: "neutral",
  no_response: "muted",
  running: "warn",
  partial: "warn",
  draft: "warn",
  draft_awaiting_approval: "warn",
  pending: "warn",
};

export function StatusBadge({ status, label }: { status: string | null | undefined; label?: string }) {
  const s = status ?? "unknown";
  const text = label ?? (s === "draft_awaiting_approval" ? "Draft — awaiting approval" : humanize(s));
  return <span className={`badge badge-${STATUS_TONE[s] ?? "neutral"}`}>{text}</span>;
}

// Honest marker for features that are not built yet.
export function NotImplemented({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="notice notice-todo" role="note">
      <strong>
        <span className="badge badge-todo">Not yet implemented</span> {title}
      </strong>
      <div>{children}</div>
    </div>
  );
}

export function Operational({ children }: { children: ReactNode }) {
  return (
    <div className="notice notice-ok" role="note">
      <span className="badge badge-good">Operational</span> {children}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function ExternalLink({ href, children }: { href: string | null | undefined; children: ReactNode }) {
  const h = safeHref(href);
  if (!h) return <>{children}</>;
  return (
    <a href={h} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

// The one figure a page leads with: a large number and what it counts.
export function LeadFigure({ value, label, hint, href }: { value: ReactNode; label: ReactNode; hint?: ReactNode; href?: string }) {
  const body = (
    <>
      <div className="lead-figure-value">{value}</div>
      <div className="lead-figure-label">{label}</div>
      {hint && <div className="lead-figure-hint">{hint}</div>}
    </>
  );
  return href ? <Link href={href} className="lead-figure lead-figure-link">{body}</Link> : <div className="lead-figure">{body}</div>;
}

export function Stat({ label, value, hint, tone, href }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "green" | "orange" | "purple" | "red"; href?: string }) {
  const cls = (tone ? `stat stat-${tone}` : "stat") + (href ? " stat-link" : "");
  const body = (
    <>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </>
  );
  return href ? <Link href={href} className={cls}>{body}</Link> : <div className={cls}>{body}</div>;
}

// Horizontal bar for simple CSS charts. max must be > 0.
export function Bar({ value, max, tone = "accent" }: { value: number; max: number; tone?: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <span className="bar" aria-hidden="true">
      <span className={`bar-fill bar-${tone}`} style={{ width: `${pct}%` }} />
    </span>
  );
}

export function DbError({ what }: { what: string }) {
  return (
    <div className="notice notice-bad" role="alert">
      Could not load {what} from the database. The connection or the role&apos;s permissions may be failing; check{" "}
      <Link href="/integrations">Integrations</Link>.
    </div>
  );
}
