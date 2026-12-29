import { NextResponse, type NextRequest } from "next/server";
import { leadWriter } from "@/lib/db";
import { sameOrigin } from "@/lib/gate";

// The Leads page's "Called" checkbox. The dashboard has two writes: this one and the
// interview checklist. middleware.ts requires sign-in here.
// career_reader has no write grant on any table, so the transaction is opened
// read-write only to call career.set_phone_lead_called (migration 0600), which
// can do nothing but flip one lead between not_called and called.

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
  const { id, called } = (body ?? {}) as { id?: unknown; called?: unknown };
  if (typeof id !== "string" || !/^\d{1,18}$/.test(id) || typeof called !== "boolean") {
    return NextResponse.json({ error: "Expected { id: digits, called: boolean }." }, { status: 400, headers });
  }

  try {
    const rows = await leadWriter().begin("read write", (sql) =>
      sql<{ call_status: string; called_on: Date | null }[]>`
        select call_status, called_on from career.set_phone_lead_called(${id}::bigint, ${called})`,
    );
    if (rows.length === 0) return NextResponse.json({ error: "No such lead." }, { status: 404, headers });
    return NextResponse.json(rows[0], { headers });
  } catch (err) {
    console.error("leads/called failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not save. Try again." }, { status: 500, headers });
  }
}
