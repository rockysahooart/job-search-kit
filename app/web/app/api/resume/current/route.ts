import { NextResponse } from "next/server";
import { reader } from "@/lib/db";

export const dynamic = "force-dynamic";

// Always the newest approved base resume, so every "Download resume" button stays current.
export async function GET() {
  const sql = reader();
  const rows = await sql<{ id: string }[]>`
    select f.id::text as id
      from career.resume_versions v
      join career.resume_files f on f.resume_version_id = v.id and f.format = 'pdf'
     where v.kind = 'base' and v.status = 'approved'
     order by v.id desc
     limit 1`;
  if (!rows[0]) return new NextResponse("No approved resume yet.", { status: 404 });
  return new NextResponse(null, { status: 307, headers: { Location: `/api/resume-files/${rows[0].id}` } });
}
