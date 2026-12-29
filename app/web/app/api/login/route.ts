import { NextResponse, type NextRequest } from "next/server";
import { GATE_COOKIE, passwordOk, safeNext, sessionToken } from "@/lib/gate";

// The address the browser used, so a redirect never leaves it.
function base(req: NextRequest) {
  const proto = (req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol).replace(/:?$/, ":");
  return `${proto}//${req.headers.get("host") ?? req.nextUrl.host}`;
}

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const pw = String(form.get("password") ?? "");
  const next = safeNext(String(form.get("next") ?? "/"));
  if (!(await passwordOk(pw))) {
    // Slow down guessing a short password.
    await new Promise((r) => setTimeout(r, 1500));
    const back = new URL("/login", base(req));
    back.searchParams.set("error", "1");
    if (next !== "/") back.searchParams.set("next", next);
    return NextResponse.redirect(back, 303);
  }
  const token = await sessionToken();
  if (!token) return new NextResponse("No password is set.", { status: 503 });
  const res = NextResponse.redirect(new URL(next, base(req)), 303);
  res.cookies.set(GATE_COOKIE, token, {
    httpOnly: true,
    secure: (req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol).startsWith("https"),
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}
