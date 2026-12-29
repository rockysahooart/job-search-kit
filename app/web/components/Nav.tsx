"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import type { Contact } from "@/lib/me";
import { CopyField } from "@/components/CopyField";

export type NavItem = { href: string; label: string; hint: string };
export const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: "Apply",
    items: [
      { href: "/", label: "Overview", hint: "Start here" },
      { href: "/jobs", label: "Job Feed", hint: "No-account jobs first" },
      { href: "/queue", label: "Application Queue", hint: "Finish a form" },
      { href: "/applications", label: "Applications", hint: "Track replies" },
    ],
  },
  {
    title: "Leads",
    items: [
      { href: "/account-leads", label: "Account Needed", hint: "Yours to finish" },
      { href: "/linkedin", label: "LinkedIn Leads", hint: "Hiring-manager posts" },
      { href: "/easy-apply", label: "Easy Apply", hint: "LinkedIn-only listings" },
      { href: "/leads", label: "Phone Leads", hint: "Call a front desk" },
    ],
  },
  {
    title: "Resumes",
    items: [
      { href: "/resumes", label: "Resume Versions", hint: "What changed, what worked" },
      { href: "/profile", label: "Candidate Profile", hint: "Form answers" },
    ],
  },
  {
    title: "Review",
    items: [
      { href: "/insights", label: "Insights", hint: "What to do next" },
      { href: "/study", label: "Interview Study Guide", hint: "Flashcards and quizzes" },
      { href: "/analytics", label: "Analytics", hint: "What's working" },
    ],
  },
  {
    title: "Setup",
    items: [
      { href: "/integrations", label: "Integrations", hint: "Gmail and feeds" },
      { href: "/settings", label: "Settings", hint: "Access" },
    ],
  },
];
export const NAV: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

// Phone tab bar: the four pages used most, then More for everything else.
const TABS = [
  { href: "/", label: "Home" },
  { href: "/jobs", label: "Jobs" },
  { href: "/applications", label: "Applied" },
  { href: "/insights", label: "Insights" },
];

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");
}

function Links({ pathname }: { pathname: string }) {
  return (
    <>
      {NAV_GROUPS.map((g) => (
        <div className="nav-group" key={g.title}>
          <div className="nav-group-title">{g.title}</div>
          <ul>
            {g.items.map((item) => {
              const active = isActive(pathname, item.href);
              const inner = (
                <>
                  <span className="nav-label">{item.label}</span>
                  <span className="nav-hint">{item.hint}</span>
                </>
              );
              return (
                <li key={item.href}>
                  <Link href={item.href} aria-current={active ? "page" : undefined} className={active ? "active" : ""}>
                    {inner}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </>
  );
}

function QuickKit({ contact }: { contact: Contact }) {
  return (
    <div className="side-kit">
      <a className="side-resume" href="/api/resume/current" download>
        ↓ Download resume
      </a>
      <div className="nav-group-title">Quick copy</div>
      <ul className="side-copy">
        {contact.map((c) => (
          <CopyField key={c.label} label={c.label} value={c.value} compact />
        ))}
      </ul>
    </div>
  );
}

// Line icons for the bottom bar (24px grid, stroke follows the text colour).
const ICONS: Record<string, ReactNode> = {
  "/": <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />,
  "/jobs": (
    <>
      <rect x="3" y="7" width="18" height="13" rx="2" />
      <path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18" />
    </>
  ),
  "/applications": <path d="M21 3 10 14M21 3l-7 18-4-7-7-4z" />,
  "/insights": <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3z" />,
  "/analytics": <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  more: (
    <>
      <circle cx="5" cy="12" r="1.4" />
      <circle cx="12" cy="12" r="1.4" />
      <circle cx="19" cy="12" r="1.4" />
    </>
  ),
};
function Icon({ name }: { name: string }) {
  return (
    <svg className="tab-icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

export function Nav({ contact }: { contact: Contact }) {
  const pathname = usePathname();
  const menu = useRef<HTMLDetailsElement>(null);
  const more = useRef<HTMLDetailsElement>(null);
  const current = NAV.find((n) => isActive(pathname, n.href))?.label ?? "Menu";

  // Close the phone menus after navigating.
  useEffect(() => {
    if (menu.current) menu.current.open = false;
    if (more.current) more.current.open = false;
  }, [pathname]);

  return (
    <>
      <aside className="sidebar" aria-label="Primary">
        <div className="brand">Job search</div>
        <nav>
          <Links pathname={pathname} />
        </nav>
        <QuickKit contact={contact} />
      </aside>

      <header className="topbar">
        <div className="topbar-title">
          <span className="brand">Job search</span>
          <span className="topbar-current">{current}</span>
        </div>
        <details ref={menu} className="menu">
          <summary className="menu-button" aria-label="Open menu">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
            Menu
          </summary>
          <div className="menu-sheet">
            <nav aria-label="All pages">
              <Links pathname={pathname} />
            </nav>
            <QuickKit contact={contact} />
          </div>
        </details>
      </header>

      <nav className="tabbar" aria-label="Main">
        {TABS.map((t) => {
          const active = isActive(pathname, t.href);
          return (
            <Link key={t.href} href={t.href} className="tab" aria-current={active ? "page" : undefined}>
              <Icon name={t.href} />
              <span>{t.label}</span>
            </Link>
          );
        })}
        <details ref={more} className="tab-more">
          <summary className="tab" aria-current={TABS.some((t) => isActive(pathname, t.href)) ? undefined : "page"}>
            <Icon name="more" />
            <span>More</span>
          </summary>
          <div className="tab-sheet">
            <Links pathname={pathname} />
            <QuickKit contact={contact} />
          </div>
        </details>
      </nav>
    </>
  );
}
