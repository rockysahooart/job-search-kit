import "server-only";
import { cache } from "react";
import { reader } from "@/lib/db";
import { safe } from "@/lib/safe";

// Who the user is, from career.app_settings (loaded by scripts/settings.py).
export type Me = {
  name: string;
  email: string | null;
  phone: string | null;
  linkedin: string | null;
  portfolio: string | null;
  city: string | null;
  region: string | null;
  home: [number, number] | null;
  roleNoun: string;
  titles: string[];
  years: number | null;
  applyMode: "review" | "submit";
  feedTimes: string[];
  gmailTimes: string[];
};
export type Contact = { label: string; value: string }[];

export const getMe = cache(async (): Promise<Me> => {
  const res = await safe("settings", reader()<{ key: string; value: unknown }[]>`select key, value from career.app_settings`);
  const m = new Map(res.ok ? res.data.map((r) => [r.key, r.value]) : []);
  const text = (k: string) => (typeof m.get(k) === "string" && m.get(k) ? (m.get(k) as string) : null);
  const number = (k: string) => (typeof m.get(k) === "number" ? (m.get(k) as number) : null);
  const list = (k: string) => (Array.isArray(m.get(k)) ? (m.get(k) as unknown[]).map(String) : []);
  const lat = number("home_lat");
  const lon = number("home_lon");
  return {
    name: text("name") ?? "",
    email: text("email"),
    phone: text("phone"),
    linkedin: text("linkedin"),
    portfolio: text("portfolio"),
    city: text("city"),
    region: text("region"),
    home: lat != null && lon != null ? [lat, lon] : null,
    roleNoun: text("role_noun") ?? "candidate",
    titles: list("titles"),
    years: number("years_experience"),
    applyMode: text("apply_mode") === "submit" ? "submit" : "review",
    feedTimes: list("feed_schedule"),
    gmailTimes: list("gmail_schedule"),
  };
});

// The details application forms ask for first, shown with Copy buttons.
export function contactOf(me: Me): Contact {
  const rows: [string, string | null][] = [
    ["Name", me.name || null],
    ["Email", me.email],
    ["Phone", me.phone],
    ["LinkedIn", me.linkedin],
    ["Portfolio", me.portfolio],
    ["Location", [me.city, me.region].filter(Boolean).join(", ") || null],
  ];
  return rows.filter((r): r is [string, string] => r[1] != null).map(([label, value]) => ({ label, value }));
}

// "08:00" -> "8:00 AM"
export function clock(t: string): string {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m || 0).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
export const times = (list: string[]) => list.map(clock).join(" and ");
