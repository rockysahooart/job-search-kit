import { NextResponse } from "next/server";
import { reader } from "@/lib/db";

export const dynamic = "force-dynamic";

// RFC 6266 filename: ASCII fallback plus UTF-8 form.
function disposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

const ALLOWED_MIME = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
  "text/plain; charset=utf-8",
]);

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,18}$/.test(id)) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  const rows = await reader()<{ filename: string; mime_type: string; bytes: Buffer }[]>`
    select filename, mime_type, bytes from career.resume_files where id = ${id}::bigint`;
  const file = rows[0];
  if (!file) return NextResponse.json({ error: "not found" }, { status: 404 });

  const mime = ALLOWED_MIME.has(file.mime_type) ? file.mime_type : "application/octet-stream";
  return new NextResponse(new Uint8Array(file.bytes), {
    status: 200,
    headers: {
      "Content-Type": mime,
      "Content-Length": String(file.bytes.byteLength),
      "Content-Disposition": disposition(file.filename),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
