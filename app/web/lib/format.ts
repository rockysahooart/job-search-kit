// Display helpers. Times are shown in the user's time zone, matching the SQL views.
import { TZ } from "@/lib/tz";

type DateLike = Date | string | null | undefined;

function toDate(v: DateLike): Date | null {
  if (v == null) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function fmtDateTime(v: DateLike, empty = "—"): string {
  const d = toDate(v);
  if (!d) return empty;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
}

export function fmtDate(v: DateLike, empty = "—"): string {
  const d = toDate(v);
  if (!d) return empty;
  return new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "short", day: "numeric", year: "numeric" }).format(d);
}

// For SQL `date` values (no time zone): format the calendar date as-is.
export function fmtCalendarDate(v: DateLike, empty = "—"): string {
  const d = toDate(v);
  if (!d) return empty;
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(d);
}

export function fmtMonth(v: DateLike, empty = "—"): string {
  const d = toDate(v);
  if (!d) return empty;
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", year: "numeric" }).format(d);
}

export function fmtRelative(v: DateLike): string {
  const d = toDate(v);
  if (!d) return "";
  const diffMs = Date.now() - d.getTime();
  const mins = Math.round(diffMs / 60000);
  if (Math.abs(mins) < 1) return "just now";
  const fmt = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (Math.abs(mins) < 60) return fmt.format(-mins, "minute");
  const hours = Math.round(mins / 60);
  if (Math.abs(hours) < 48) return fmt.format(-hours, "hour");
  return fmt.format(-Math.round(hours / 24), "day");
}

export function fmtBytes(n: number | string | null | undefined): string {
  const v = typeof n === "string" ? Number(n) : n;
  if (v == null || Number.isNaN(v)) return "";
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${Math.round(v / 1024)} KB`;
  return `${(v / 1024 / 1024).toFixed(1)} MB`;
}

export function humanize(s: string | null | undefined, empty = "—"): string {
  if (!s) return empty;
  const t = s.replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function fmtMoney(n: number | null | undefined, currency = "USD"): string {
  if (n == null) return "—";
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
  } catch {
    return `${n} ${currency}`;
  }
}

// Only render http(s) links that come from the database.
export function safeHref(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

// Gmail deep links only.
export function gmailHref(url: string | null | undefined): string | null {
  const h = safeHref(url);
  return h && h.startsWith("https://mail.google.com/") ? h : null;
}

export function num(v: number | string | null | undefined): number {
  if (v == null) return 0;
  const n = typeof v === "string" ? Number(v) : v;
  return Number.isFinite(n) ? n : 0;
}
