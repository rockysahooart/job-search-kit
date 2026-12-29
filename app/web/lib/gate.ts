// Site-wide password gate. SITE_PASSWORD_HASH holds "salt:PBKDF2-SHA256", never the
// password (scripts/setup.py password writes it). The session cookie is an HMAC of
// that hash keyed with GATE_SECRET, a random value kept in the environment, so a new
// password or a new GATE_SECRET signs every device out.
//
// Without a password the dashboard opens only on the user's own computer:
// CAREER_LOCAL=1 and a localhost address. Anywhere else it stays closed.
export const GATE_COOKIE = "cw_gate";
const ITERATIONS = 210_000;

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const passHash = () => process.env.SITE_PASSWORD_HASH ?? "";

export function sameText(a: string, b: string): boolean {
  const n = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export function isOpenLocally(host: string | null): boolean {
  return process.env.CAREER_LOCAL === "1" && !process.env.VERCEL && !passHash() && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host ?? "");
}

export async function passwordOk(pw: string): Promise<boolean> {
  const [salt, want] = passHash().split(":");
  if (!/^[0-9a-f]{32}$/.test(salt ?? "") || !/^[0-9a-f]{64}$/.test(want ?? "")) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bytes = Uint8Array.from(salt.match(/../g)!.map((h) => parseInt(h, 16)));
  return sameText(hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: bytes, iterations: ITERATIONS }, key, 256)), want);
}

// null when the password or GATE_SECRET is missing: callers must refuse, never fall open.
export async function sessionToken(): Promise<string | null> {
  const secret = process.env.GATE_SECRET ?? "";
  if (secret.length < 32 || !passHash()) return null;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${passHash()}:session:v1`)));
}

// Only same-site paths, never "//host" or "/\\host".
export function safeNext(v: string | null | undefined): string {
  return v && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v : "/";
}

// The dashboard's two write routes accept requests only from its own pages.
export function sameOrigin(req: { headers: Headers }): boolean {
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
