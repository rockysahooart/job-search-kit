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
