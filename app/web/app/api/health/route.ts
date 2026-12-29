import { NextResponse } from "next/server";
import { reader } from "@/lib/db";

export const dynamic = "force-dynamic";

// Unauthenticated monitoring endpoint. Returns no personal data.
export async function GET() {
  let db: "ok" | "error" = "error";
  try {
    const rows = await reader()`select 1 as one`;
    if (rows[0]?.one === 1) db = "ok";
  } catch {
    db = "error";
  }
  return NextResponse.json(
    { ok: true, db, time: new Date().toISOString() },
    { status: db === "ok" ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
