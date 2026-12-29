"use client";

import { useState } from "react";

export type PrepItem = { when?: string; text: string; href?: string; done?: boolean };

// Interview prep as a timeline grouped by when it happens. Each item has a
// check mark that saves immediately.
export function PrepTimeline({ interviewId, items }: { interviewId: string; items: PrepItem[] }) {
  const [done, setDone] = useState<boolean[]>(items.map((i) => !!i.done));
  const [error, setError] = useState<string | null>(null);
  const count = done.filter(Boolean).length;

  async function toggle(index: number, next: boolean) {
    setDone((d) => d.map((v, n) => (n === index ? next : v)));
    setError(null);
    try {
      const res = await fetch("/api/interviews/prep", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: interviewId, index, done: next }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "Could not save.");
    } catch (e) {
      setDone((d) => d.map((v, n) => (n === index ? !next : v)));
      setError(e instanceof Error ? e.message : "Could not save.");
    }
  }

  // Group consecutive items by their "when" label, keeping each item's index.
  const groups: { when: string; rows: { item: PrepItem; index: number }[] }[] = [];
  items.forEach((item, index) => {
    const when = item.when ?? "Prepare";
    const last = groups[groups.length - 1];
    if (last && last.when === when) last.rows.push({ item, index });
    else groups.push({ when, rows: [{ item, index }] });
  });

  return (
    <div className="prep">
      <div className="prep-head">
        <h3 className="prep-title">Prepare</h3>
        <span className="prep-count">
          {count} of {items.length} done
        </span>
      </div>
      <ol className="prep-timeline">
        {groups.map((g) => (
          <li key={g.when} className="prep-phase">
            <p className="prep-when">{g.when}</p>
            <ul className="prep-items">
              {g.rows.map(({ item, index }) => (
                <li key={index} className={done[index] ? "prep-item is-done" : "prep-item"}>
                  <label className="prep-check">
                    <input type="checkbox" checked={done[index]} onChange={(e) => toggle(index, e.target.checked)} />
                    <span className="prep-text">{item.text}</span>
                  </label>
                  {item.href ? (
                    <a className="prep-link" href={item.href} target="_blank" rel="noopener noreferrer">
                      Open link
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
      {error ? (
        <p className="prep-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
