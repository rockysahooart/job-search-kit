"use client";
import { useState } from "react";

async function writeClipboard(value: string) {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const t = document.createElement("textarea");
    t.value = value;
    document.body.appendChild(t);
    t.select();
    document.execCommand("copy");
    t.remove();
  }
}

export function CopyButton({ value, label, compact }: { value: string; label: string; compact?: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <>
      <button
        type="button"
        className={compact ? "copy-btn copy-btn-sm" : "copy-btn"}
        onClick={async () => {
          await writeClipboard(value);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }}
        aria-label={`Copy ${label}`}
        title={`Copy ${value}`}
      >
        {done ? "Copied ✓" : "Copy"}
      </button>
      <span className="sr-only" aria-live="polite">
        {done ? `${label} copied` : ""}
      </span>
    </>
  );
}

export function CopyField({ label, value, compact }: { label: string; value: string; compact?: boolean }) {
  return (
    <li className={compact ? "copy-field copy-field-sm" : "copy-field"}>
      <span className="copy-label">{label}</span>
      <code className="copy-value">{value}</code>
      <CopyButton value={value} label={label} compact={compact} />
    </li>
  );
}
