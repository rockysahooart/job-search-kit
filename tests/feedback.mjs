// Checks the questionnaire's encryption. Run: node tests/feedback.mjs
import assert from "node:assert/strict";
import { seal, open } from "../docs/setup/crypto.mjs";

const pair = async () => {
  const k = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  return { pub: await crypto.subtle.exportKey("jwk", k.publicKey), priv: await crypto.subtle.exportKey("jwk", k.privateKey) };
};
const a = await pair(), b = await pair();
const value = { date: "2026-01-01", answers: [{ question: "How was it?", answer: "Fine. Ünïcödé 🙂\nSecond line." }] };
const text = await seal(a.pub, value);

assert.deepEqual(await open(a.priv, text), value, "the right key opens it");
assert.deepEqual(await open(a.priv, text.replace(/(.{70})/g, "$1\n")), value, "line breaks added in email are fine");
assert.notEqual(text, await seal(a.pub, value), "the same answers never look the same twice");
assert.ok(!Buffer.from(text.slice(5), "base64url").includes("How was it"), "nothing readable is left in it");
assert.equal(text.length, (await seal(a.pub, { date: "x", answers: [] })).length, "short answers have the same length");
await assert.rejects(open(b.priv, text), /different key/);
for (const at of [30, 100, 200, text.length - 5]) {
  const changed = text.slice(0, at) + (text[at] === "A" ? "B" : "A") + text.slice(at + 1);
  await assert.rejects(open(a.priv, changed), "any change is refused");
}
await assert.rejects(open(a.priv, text.slice(0, -400)), /cut off/);
await assert.rejects(open(a.priv, "hello"), /isn't an encrypted/);
const long = { date: "x", answers: [{ question: "q", answer: "é".repeat(60000) }] };
assert.deepEqual(await open(a.priv, await seal(a.pub, long)), long, "long answers work");
console.log("Encryption checks passed.");

import { clean, hidden, madeUpName } from "../docs/setup/privacy.mjs";
const gone = {
  "Mail me at zoe.smith+jobs@mail.example.co.uk ok": ["zoe", "example"],
  "Call (512) 555-0147 or +44 20 7946 0958, 512.555.0147": ["555", "7946"],
  "My SSN 123-45-6789": ["6789"],
  "I live at 1200 N Oak Hill Lane, Springfield": ["Oak", "1200"],
  "See https://www.linkedin.com/in/zoe-smith and linkedin.com/in/zsmith": ["smith"],
  "It wrote to /Users/zoesmith/job-search and C:\\Users\\Zoe\\job-search": ["zoesmith", "Zoe"],
  "password: hunter2, the token is abc123": ["hunter2", "abc123"],
  ["It printed " + "sk-" + "ant-" + "Qx7Lm2".repeat(5)]: ["Qx7Lm2"],
  ["ghp_" + "Ab3dEf".repeat(6)]: ["Ab3dEf"],
  "GATE_SECRET Zk3v9QpL2mXw8RtYbN5cHd7JfAe1": ["Zk3v9"],
  "I'm @zoesmith there": ["zoesmith"],
};
for (const [text, words] of Object.entries(gone)) for (const w of words) assert.ok(!clean(text).includes(w), `${w} left in: ${clean(text)}`);
for (const same of ["It said PostgreSQL 16 was missing, so I ran brew install postgresql@16.", "The dashboard opened at http://localhost:4311 after 25 minutes.",
  "Step 2 failed twice, then Node.js 22.23.5 worked.", "It found 1200 jobs on 10 boards.", "I pressed yes 3 times. It was okay."]) {
  assert.equal(clean(same), same, "ordinary feedback is left alone");
}
assert.equal(clean("Zoë Smith said Zoë's agent called Acme Corp. Smithy stayed.", hidden("Zoë Smith, Acme Corp")),
  "[name removed] said [name removed]'s agent called [name removed]. Smithy stayed.");
assert.match(madeUpName(), /^[A-Z][a-z]+ [A-Z][a-z]+ \d\d$/);
assert.ok(new Set(Array.from({ length: 200 }, madeUpName)).size > 190, "names vary");
console.log("Privacy checks passed.");

// The results database, in a temporary folder with its own keys.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "jsk-feedback-"));
try {
  const env = { ...process.env, JSK_FEEDBACK_HOME: join(dir, "home"), JSK_FEEDBACK_PUBLIC: join(dir, "public.mjs") };
  const tool = (...args) => execFileSync(process.execPath, ["feedback/read.mjs", ...args], { env, encoding: "utf8" });
  tool("keygen");
  const { default: pub } = await import(`file://${join(dir, "public.mjs")}`);
  const person = (name, story) => ({ name, date: "2026-01-02", answers: [
    { id: "agent", question: "Which agent will you use?", answer: "Codex" }, { id: "story", question: "What happened?", answer: story }] });
  const inbox = join(dir, "in"); execFileSync(process.execPath, ["-e", `require("fs").mkdirSync(${JSON.stringify(inbox)})`]);
  const sealedOne = await seal(pub, person("Calm Fox 11", "Robert'); drop table answers;--\n\u001b[31mred"));
  writeFileSync(join(inbox, "calm-fox-11.txt"), sealedOne);
  writeFileSync(join(inbox, "calm-fox-11 (1).txt"), sealedOne.replace(/(.{76})/g, "$1\r\n"));
  writeFileSync(join(inbox, "bold-owl-22.txt"), await seal(pub, person("Bold Owl 22", "=HYPERLINK(1)")));
  writeFileSync(join(inbox, "shopping.txt"), "milk");
  assert.match(tool("add", inbox), /2 new, 1 already saved, 0 could not/);
  assert.match(tool("add", inbox), /0 new, 3 already saved/);
  assert.match(tool("list"), /1\. .*\n2\. /);
  const report = tool("report");
  assert.ok(report.includes("2 of 2 answered") && report.includes("drop table answers") && !report.includes("\u001b"));
  const csv = join(dir, "out.csv"); tool("export", csv);
  assert.ok(readFileSync(csv, "utf8").includes(`"'=HYPERLINK(1)"`), "formulas can't run in a spreadsheet");
  writeFileSync(join(inbox, "wrong.txt"), await seal(a.pub, person("x", "y")));
  assert.equal(spawnSync(process.execPath, ["feedback/read.mjs", "add", inbox], { env }).status, 1, "files for another key are reported");
  const fox = tool("list").match(/(\d+)\. Calm Fox/)[1]; tool("delete", fox);
  assert.ok(!tool("report").includes("Calm Fox") && !readFileSync(join(dir, "home", "feedback.db")).includes("drop table answers"), "deleted for good");
  if (process.platform !== "win32") assert.equal(statSync(join(dir, "home", "feedback.db")).mode & 0o777, 0o600);

  // The online inbox: the same code Vercel runs, on this computer with storage in memory.
  const { handle } = await import("../feedback/inbox/api/_inbox.mjs");
  const { createServer } = await import("node:http");
  const { promisify } = await import("node:util"), { execFile } = await import("node:child_process");
  const point = (k) => Buffer.concat([Buffer.from([4]), Buffer.from(k.x, "base64url"), Buffer.from(k.y, "base64url")]);
  const { createHash } = await import("node:crypto");
  const kept = new Map(), page = "https://page.example", secret = "test-secret";
  const store = { has: async (i) => kept.has(i), count: async () => kept.size, put: async (i, t) => kept.set(i, t), list: async () => [...kept.keys()], get: async (i) => kept.get(i) ?? null, remove: async (i) => kept.delete(i) };
  const setup = { origin: page, secret, keyId: createHash("sha256").update(point(pub)).digest("hex").slice(0, 16) };
  const call = (method, { body, headers = {}, query = "" } = {}) => handle(new Request(`https://inbox.example/api${query}`, { method, body, headers }), store, setup);
  const post = (body, origin = page) => call("POST", { body, headers: { origin } });
  const good = await seal(pub, person("Kind Hare 33", "Sent from the page"));
  assert.equal((await post(good)).status, 200);
  assert.equal((await post(good)).status, 200);
  assert.equal(kept.size, 1, "sending twice keeps one copy");
  assert.equal((await post(good, "https://other.example")).status, 403);
  for (const junk of ["hello", "", "JSK1.AAAA", good.slice(0, -30), JSON.stringify(person("x", "y")), await seal(a.pub, person("x", "y")), good + "A".repeat(200000)]) {
    assert.ok([400, 413].includes((await post(junk)).status), "only feedback encrypted for this owner gets in");
  }
  const held = [...kept.keys()][0];
  for (const headers of [{}, { authorization: "Bearer wrong" }, { authorization: "Bearer undefined" }]) for (const [m, query] of [["GET", ""], ["GET", `?id=${held}`], ["DELETE", `?id=${held}`]]) {
    assert.equal((await call(m, { headers, query })).status, 401, "nobody else can list, read or remove feedback");
  }
  assert.equal((await handle(new Request("https://inbox.example/api", { headers: { authorization: "Bearer undefined" } }), store, { ...setup, secret: undefined })).status, 401);
  assert.equal((await call("GET", { query: "?id=../x", headers: { authorization: `Bearer ${secret}` } })).status, 400);
  const full = { ...store, has: async () => false, count: async () => 500 };
  assert.equal((await handle(new Request("https://inbox.example/api", { method: "POST", body: good, headers: { origin: page } }), full, setup)).status, 503);
  const server = createServer(async (q, r) => {
    const s = await handle(new Request(`http://localhost${q.url}`, { method: q.method, headers: { authorization: q.headers.authorization ?? "" } }), store, setup);
    r.writeHead(s.status).end(await s.text());
  }).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  try {
    writeFileSync(join(dir, "home", "inbox.json"), JSON.stringify({ url: `http://127.0.0.1:${server.address().port}/api`, secret }));
    const collect = async () => (await promisify(execFile)(process.execPath, ["feedback/read.mjs", "fetch"], { env })).stdout;
    assert.match(await collect(), /Kind Hare 33[\s\S]*1 new/);
    assert.equal(kept.size, 0, "it leaves the inbox once it is saved");
    assert.match(await collect(), /0 new, 0 already saved/);
    assert.ok(tool("report").includes("Sent from the page"));
  } finally { server.close(); }
  console.log("Inbox checks passed.");
  console.log("Results database checks passed.");
} finally { rmSync(dir, { recursive: true, force: true }); }
