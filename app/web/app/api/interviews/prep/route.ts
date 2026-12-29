import { NextResponse, type NextRequest } from "next/server";
import { leadWriter } from "@/lib/db";
import { sameOrigin } from "@/lib/gate";

// Overview's interview prep checklist. middleware.ts requires sign-in here.
// career_reader has no write grant, so the
// transaction is opened read-write only to call career.set_interview_prep_done,
// which can do nothing but flip one prep item's "done" flag.

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const headers = { "Cache-Control": "no-store" };
  if (!sameOrigin(req)) return NextResponse.json({ error: "Cross-site request refused." }, { status: 403, headers });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Send JSON." }, { status: 400, headers });
  }
  const { id, index, done } = (body ?? {}) as { id?: unknown; index?: unknown; done?: unknown };
  if (typeof id !== "string" || !/^\d{1,18}$/.test(id) || typeof index !== "number" || !Number.isInteger(index) || index < 0 || index > 99 || typeof done !== "boolean") {
    return NextResponse.json({ error: "Expected { id: digits, index: integer, done: boolean }." }, { status: 400, headers });
  }

  try {
    const rows = await leadWriter().begin("read write", (sql) =>
      sql<{ done: boolean }[]>`select done from career.set_interview_prep_done(${id}::bigint, ${index}::int, ${done})`,
    );
    if (rows.length === 0) return NextResponse.json({ error: "No such prep item." }, { status: 404, headers });
    return NextResponse.json(rows[0], { headers });
  } catch (err) {
    console.error("interviews/prep failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not save. Try again." }, { status: 500, headers });
  }
}
