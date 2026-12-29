// Receives encrypted walkthrough feedback and holds it until the owner collects it.
// It has no key, so it can't read any of it. It keeps no names, addresses or logs of its own.
import { createHash, timingSafeEqual } from "node:crypto";

const MAX_TEXT = 200_000; // characters in one submission
const MAX_WAITING = 500;  // submissions held at once, so nobody can fill the storage
const digest = (v) => createHash("sha256").update(v).digest();

// True only for text in the page's format, encrypted for this owner's key.
export function valid(text, keyId) {
  if (text.length > MAX_TEXT || !/^JSK1\.[A-Za-z0-9_-]+$/.test(text)) return false;
  const bytes = Buffer.from(text.slice(5), "base64url");
  return bytes.length >= 85 + 2048 + 16 && (bytes.length - 85 - 16) % 2048 === 0
    && bytes.subarray(0, 8).toString("hex") === keyId;
}

// `store` needs has, count, put, list, get and remove. `env` needs origin, keyId and secret.
export async function handle(request, store, env) {
  const headers = { "Access-Control-Allow-Origin": env.origin, Vary: "Origin", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  const reply = (status, body) => Response.json(body, { status, headers });

  if (request.method === "POST") {
    if (request.headers.get("origin") !== env.origin) return reply(403, { error: "Not from the walkthrough page." });
    if (Number(request.headers.get("content-length")) > MAX_TEXT) return reply(413, { error: "Too long." });
    const text = await request.text();
    if (!valid(text, env.keyId)) return reply(400, { error: "Not encrypted feedback for this owner." });
    const id = digest(text).toString("hex"); // sending the same text twice keeps one copy
    if (!(await store.has(id))) {
      if ((await store.count()) >= MAX_WAITING) return reply(503, { error: "The inbox is full." });
      await store.put(id, text);
    }
    return reply(200, { ok: true });
  }

  // Everything else is for the owner's computer only.
  const given = request.headers.get("authorization") ?? "";
  if (!env.secret || !timingSafeEqual(digest(given), digest(`Bearer ${env.secret}`))) return reply(401, { error: "Not allowed." });
  const id = new URL(request.url).searchParams.get("id");
  if (id !== null && !/^[0-9a-f]{64}$/.test(id)) return reply(400, { error: "Bad id." });
  if (request.method === "GET" && id === null) return reply(200, { waiting: await store.list() });
  if (request.method === "GET") {
    const text = await store.get(id);
    return text === null ? reply(404, { error: "Not found." }) : reply(200, { text });
  }
  if (request.method === "DELETE" && id !== null) { await store.remove(id); return reply(200, { ok: true }); }
  return reply(405, { error: "Not supported." });
}
