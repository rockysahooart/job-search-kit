#!/usr/bin/env node
// Makes the key pair for the setup walkthrough, opens the feedback people send,
// and keeps it all in a private database on this computer. Needs Node.js 22.13 or newer.
//
//   node feedback/read.mjs keygen          make the keys, once
//   node feedback/read.mjs <file>          show one file without saving it
//   node feedback/read.mjs fetch           collect new feedback sent from the page
//   node feedback/read.mjs add [<path>]    save new feedback from a file or folder (default: Downloads)
//   node feedback/read.mjs list            everyone who has sent feedback
//   node feedback/read.mjs show <number>   everything one person said
//   node feedback/read.mjs report          every answer, grouped by question
//   node feedback/read.mjs export <file>   save a spreadsheet (.csv)
//   node feedback/read.mjs delete <number> remove one person's feedback for good
//
// The private key, the inbox password and the database stay in ~/.job-search-kit, outside this repository.
// Never commit them or upload them.

import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { open } from "../docs/setup/crypto.mjs";

const HOME = process.env.JSK_FEEDBACK_HOME || join(homedir(), ".job-search-kit");
const PRIVATE = join(HOME, "feedback-private-key.json");
const DATABASE = join(HOME, "feedback.db");
const INBOX = join(HOME, "inbox.json"); // { "url", "secret" }
const PUBLIC = process.env.JSK_FEEDBACK_PUBLIC
  || new URL("../docs/setup/public-key.mjs", import.meta.url);

const fail = (message) => { console.error(message); process.exit(1); };
// Feedback is other people's text. Drop control characters so it can't drive the terminal.
const safe = (v, max = 20000) => String(v ?? "").slice(0, max)
  .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, " ").trim();
const line = (v, max = 300) => safe(v, max).replace(/\s+/g, " ");

async function keygen() {
  if (existsSync(PRIVATE)) fail(`You already have a key: ${PRIVATE}\nA new one could not open feedback sent to the old one.`);
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const { kty, crv, x, y, d } = await crypto.subtle.exportKey("jwk", pair.privateKey);
  mkdirSync(HOME, { recursive: true, mode: 0o700 });
  writeFileSync(PRIVATE, JSON.stringify({ kty, crv, x, y, d }), { mode: 0o600, flag: "wx" });
  writeFileSync(PUBLIC, `// Encrypts answers. It can't open them, so it is safe to publish.\nexport default ${JSON.stringify({ kty, crv, x, y }, null, 2)};\n`);
  console.log(`Private key: ${PRIVATE}\nBack it up somewhere safe. Without it, nobody can open the feedback.`);
}

function key() {
  if (!existsSync(PRIVATE)) fail("There is no private key on this computer. Copy it from your backup.");
  return JSON.parse(readFileSync(PRIVATE, "utf8"));
}

async function unseal(text) {
  const data = await open(key(), text);
  const answers = (Array.isArray(data.answers) ? data.answers : []).slice(0, 100)
    .map((a) => ({ id: line(a?.id, 60), question: line(a?.question), answer: safe(a?.answer) }))
    .filter((a) => a.id && a.answer);
  return { name: line(data.name, 60) || "No name", date: line(data.date, 10), answers };
}

const print = ({ name, date, answers }) =>
  console.log([`# ${name}`, `Sent ${date}`, ...answers.map((a) => `\n## ${a.question}\n${a.answer}`)].join("\n"));

async function database() {
  process.removeAllListeners("warning"); // Node calls its built-in SQLite experimental
  let sqlite;
  try { sqlite = await import("node:sqlite"); } catch { fail("The database needs Node.js 22.13 or newer."); }
  mkdirSync(HOME, { recursive: true, mode: 0o700 });
  if (!existsSync(DATABASE)) writeFileSync(DATABASE, "", { mode: 0o600 });
  chmodSync(DATABASE, 0o600);
  const db = new sqlite.DatabaseSync(DATABASE);
  db.exec(`pragma foreign_keys = on;
    pragma secure_delete = on;
    create table if not exists submissions (
      id integer primary key,
      test_name text not null,
      sent_on text not null,
      added_at text not null default (datetime('now')),
      fingerprint text not null unique,   -- of the encrypted text, so nothing is saved twice
      encrypted text not null             -- the original, as it was sent
    );
    create table if not exists answers (
      submission_id integer not null references submissions on delete cascade,
      question_id text not null,
      question text not null,
      answer text not null,
      position integer not null,
      primary key (submission_id, question_id)
    );
    create view if not exists people as
      select s.id, s.test_name, s.sent_on,
        max(case when a.question_id = 'agent' then a.answer end) as agent,
        max(case when a.question_id = 'computer' then a.answer end) as computer,
        max(case when a.question_id = 'reached' then a.answer end) as reached,
        max(case when a.question_id = 'time' then a.answer end) as time_taken,
        max(case when a.question_id = 'resume-asked' then a.answer end) as resume_asked,
        max(case when a.question_id = 'quote' then a.answer end) as can_quote
      from submissions s left join answers a on a.submission_id = s.id group by s.id;`);
  return db;
}

function candidates(path) {
  if (!existsSync(path)) fail(`There is nothing at ${path}`);
  const files = statSync(path).isDirectory()
    ? readdirSync(path, { withFileTypes: true }).filter((f) => f.isFile() && /\.txt$/i.test(f.name)).map((f) => join(path, f.name))
    : [path];
  return files.filter((f) => statSync(f).size < 2_000_000)
    .map((f) => [f, readFileSync(f, "utf8").trim()]).filter(([, text]) => text.startsWith("JSK1."));
}

// Saves one encrypted text. Returns "added" or "had", and throws if it can't be opened.
async function save(db, raw) {
  const text = raw.replace(/\s+/g, "");
  const print = createHash("sha256").update(text).digest("hex");
  if (db.prepare("select 1 from submissions where fingerprint = ?").get(print)) return "had";
  const data = await unseal(text);
  db.exec("begin");
  try {
    const { lastInsertRowid: id } = db.prepare("insert into submissions (test_name, sent_on, fingerprint, encrypted) values (?, ?, ?, ?)").run(data.name, data.date, print, text);
    const put = db.prepare("insert or replace into answers values (?, ?, ?, ?, ?)");
    data.answers.forEach((a, i) => put.run(id, a.id, a.question, a.answer, i));
    db.exec("commit");
    console.log(`Added ${id}: ${data.name}, ${data.answers.length} answers`);
  } catch (e) { db.exec("rollback"); throw e; }
  return "added";
}
const total = (n) => {
  console.log(`${n.added} new, ${n.had} already saved, ${n.bad} could not be opened.`);
  return n.bad ? 1 : 0;
};

async function add(path) {
  const db = await database(), n = { added: 0, had: 0, bad: 0 };
  for (const [file, raw] of candidates(path)) {
    try { n[await save(db, raw)]++; } catch (e) { n.bad++; console.error(`Could not add ${basename(file)}: ${e.message}`); }
  }
  return total(n);
}

// Collects what people sent from the page. Each one leaves the inbox only after it is safe here.
async function collect() {
  if (!existsSync(INBOX)) fail(`There is no inbox set up on this computer (${INBOX}).`);
  const { url, secret } = JSON.parse(readFileSync(INBOX, "utf8"));
  const ask = async (query = "", method = "GET") => {
    let answer;
    try { answer = await fetch(url + query, { method, headers: { Authorization: `Bearer ${secret}` }, redirect: "error", signal: AbortSignal.timeout(20000) }); }
    catch { fail("The inbox didn't answer. Check your internet connection and try again."); }
    if (!answer.ok) fail(`The inbox refused (${answer.status}). Nothing was lost.`);
    return answer.json();
  };
  const db = await database(), n = { added: 0, had: 0, bad: 0 };
  for (const id of (await ask()).waiting) {
    if (!/^[0-9a-f]{64}$/.test(id)) continue;
    const { text } = await ask(`?id=${id}`);
    try { n[await save(db, text)]++; } catch (e) {
      const kept = join(HOME, `unopened-${id.slice(0, 12)}.txt`);
      writeFileSync(kept, text, { mode: 0o600 });
      n.bad++;
      console.error(`One could not be opened, so I kept it at ${kept}: ${e.message}`);
    }
    await ask(`?id=${id}`, "DELETE");
  }
  return total(n);
}

const people = (db) => db.prepare("select * from people order by id").all();
const one = (db, id) => {
  const s = db.prepare("select * from submissions where id = ?").get(Number(id) || 0);
  if (!s) fail("There is no feedback with that number. Use list to see them.");
  return { id: s.id, name: s.test_name, date: s.sent_on, answers: db.prepare("select question_id as id, question, answer from answers where submission_id = ? order by position").all(s.id) };
};

const commands = {
  keygen: () => keygen(),
  fetch: () => collect(),
  add: (path) => add(path || join(homedir(), "Downloads")),
  async list() {
    const rows = people(await database());
    if (!rows.length) return console.log("No feedback saved yet.");
    for (const r of rows) console.log(`${r.id}. ${r.test_name}, ${r.sent_on}: ${[r.agent, r.computer, r.reached, r.time_taken].filter(Boolean).join(", ")}`);
  },
  async show(id) { print(one(await database(), id)); },
  async report() {
    const db = await database(), n = people(db).length;
    console.log(`# Setup feedback from ${n} ${n === 1 ? "person" : "people"}`);
    const rows = db.prepare("select a.*, s.test_name from answers a join submissions s on s.id = a.submission_id order by a.submission_id").all();
    const order = [...new Map(rows.map((r) => [r.question_id, r.question]))];
    for (const [id, question] of order) {
      const said = rows.filter((r) => r.question_id === id);
      console.log(`\n## ${question}\n${said.length} of ${n} answered`);
      for (const r of said) console.log(`- ${r.test_name}: ${r.answer.replace(/\n/g, "\n  ")}`);
    }
  },
  async export(path) {
    if (!path) fail("Say where to save it: node feedback/read.mjs export feedback.csv");
    if (existsSync(path)) fail(`${path} already exists, so it was not replaced.`);
    const db = await database();
    const rows = db.prepare("select s.id, s.test_name, s.sent_on, a.question, a.answer from answers a join submissions s on s.id = a.submission_id order by s.id, a.position").all();
    // A leading quote stops a spreadsheet from running an answer as a formula.
    const cell = (v) => `"${String(v).replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""')}"`;
    writeFileSync(path, "\ufeff" + [["Number", "Test name", "Sent", "Question", "Answer"], ...rows.map(Object.values)].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n", { mode: 0o600 });
    console.log(`Saved ${rows.length} answers to ${path}`);
  },
  async delete(id) {
    const db = await database(), s = one(db, id);
    db.prepare("delete from submissions where id = ?").run(s.id);
    console.log(`Deleted feedback ${s.id} from ${s.name}. The file they sent you is still wherever you saved it.`);
  },
};

const [first, second] = process.argv.slice(2);
if (!first) fail("Usage: node feedback/read.mjs fetch | add | list | show <number> | report | export <file> | delete <number> | <file>");
if (Object.hasOwn(commands, first)) process.exitCode = (await commands[first](second)) || 0;
else {
  try { print(await unseal(readFileSync(first, "utf8"))); } catch (e) { fail(`${first}: ${e.message}`); }
}
