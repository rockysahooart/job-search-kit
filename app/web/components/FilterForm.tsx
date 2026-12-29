"use client";

import { useRouter } from "next/navigation";
import type { ChangeEvent, FormEvent, ReactNode } from "react";

// A GET filter form that still works without JavaScript. With JavaScript it builds a clean URL:
// empty fields are dropped, a repeated key keeps its first value (the pressed pill comes first),
// and commas stay readable (?status=applied,interviewing).
export function FilterForm({ action, className, id, children }: { action: string; className?: string; id?: string; children: ReactNode }) {
  const router = useRouter();
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
    const data = new FormData(e.currentTarget, submitter);
    const out = new URLSearchParams();
    for (const [k, v] of data.entries()) if (typeof v === "string" && !out.has(k)) out.set(k, v);
    for (const [k, v] of [...out.entries()]) if (v === "") out.delete(k);
    const qs = out.toString().replace(/%2C/gi, ",");
    router.push(qs ? `${action}?${qs}` : action);
  }
  // Dropdowns apply as soon as they change; the search box applies on Enter.
  function onChange(e: ChangeEvent<HTMLFormElement>) {
    if ((e.target as HTMLElement).tagName === "SELECT") e.currentTarget.requestSubmit();
  }
  return (
    <form id={id} className={className} method="get" action={action} role="search" onSubmit={onSubmit} onChange={onChange}>
      {children}
    </form>
  );
}
