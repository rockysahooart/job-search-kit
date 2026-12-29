"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

// Checkbox that marks a phone lead called (or not), saved immediately.
export function CalledBox({ id, company, initial, detail }: { id: string; company: string; initial: boolean; detail?: string | null }) {
  const router = useRouter();
  const [checked, setChecked] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  async function toggle(next: boolean) {
    setChecked(next);
    setError(null);
    try {
      const res = await fetch("/api/leads/called", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, called: next }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Could not save.");
      start(() => router.refresh());
    } catch (e) {
      setChecked(!next);
      setError(e instanceof Error ? e.message : "Could not save.");
    }
  }

  return (
    <label className="called-box">
      <input
        type="checkbox"
        checked={checked}
        disabled={pending}
        onChange={(e) => toggle(e.target.checked)}
        aria-label={`Called ${company}`}
      />
      <span>{checked ? "Called" : "Not yet"}</span>
      {checked && detail && <span className="small muted called-detail">{detail}</span>}
      {error && (
        <span className="small" role="alert">
          {error}
        </span>
      )}
    </label>
  );
}
