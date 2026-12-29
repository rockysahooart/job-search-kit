import { NextResponse, type NextRequest } from "next/server";
import { GATE_COOKIE, isOpenLocally, sameText, sessionToken } from "@/lib/gate";

// Every page sits behind the password (see lib/gate.ts) except the sign-in page, its
// form handler, the health check and static files.
export const config = { matcher: ["/((?!_next/static|_next/image|icon.svg|robots.txt).*)"] };
const OPEN = new Set(["/login", "/api/login", "/api/health"]);

function pass() {
  const res = NextResponse.next();
  res.headers.set("Cache-Control", "private, no-store");
  return res;
}

// LinkedIn Leads names third parties, so it can have an extra password: set
// LINKEDIN_LEADS_PASSWORD. The browser asks for it; any user name works.
async function linkedInLock(req: NextRequest, path: string) {
  const expected = process.env.LINKEDIN_LEADS_PASSWORD;
  if (!expected || !(path === "/linkedin" || path.startsWith("/linkedin/"))) return pass();
  let given: string | null = null;
  try {
    const decoded = atob((req.headers.get("authorization") ?? "").replace(/^Basic /, "").trim());
    given = decoded.includes(":") ? decoded.slice(decoded.indexOf(":") + 1) : null;
  } catch {}
  if (given !== null && sameText(given, expected)) return pass();
  if (given !== null) await new Promise((r) => setTimeout(r, 1500)); // slows down guessing
  return new NextResponse("Password required.", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="LinkedIn leads", charset="UTF-8"', "Cache-Control": "no-store" },
  });
}

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (OPEN.has(path)) return NextResponse.next();
  if (isOpenLocally(req.headers.get("host"))) return linkedInLock(req, path);
  const token = await sessionToken();
  if (!token) {
    return new NextResponse("Closed: no password is set. Run python3 scripts/setup.py password.", {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
  if (sameText(req.cookies.get(GATE_COOKIE)?.value ?? "", token)) return linkedInLock(req, path);
  if (path.startsWith("/api/")) return new NextResponse("Sign in first.", { status: 401, headers: { "Cache-Control": "no-store" } });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = path === "/" ? "" : `?next=${encodeURIComponent(path + req.nextUrl.search)}`;
  return NextResponse.redirect(url);
}
