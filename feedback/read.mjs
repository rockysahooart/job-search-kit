#!/usr/bin/env node
// Makes the key pair for the setup walkthrough, and opens the answers people send.
//
//   node feedback/read.mjs keygen                  make the keys, once
//   node feedback/read.mjs <file> [<file> ...]     show the answers
//   node feedback/read.mjs <file> --save <folder>  also save them as Markdown
//
// The private key stays in ~/.job-search-kit, outside this repository. Never commit it.

import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { open } from "../docs/setup/crypto.mjs";

const HOME = process.env.JSK_FEEDBACK_HOME || join(homedir(), ".job-search-kit");
const PRIVATE = join(HOME, "feedback-private-key.json");
const PUBLIC = process.env.JSK_FEEDBACK_PUBLIC
  || new URL("../docs/setup/public-key.mjs", import.meta.url);

const fail = (message) => { console.error(message); process.exit(1); };
// Answers are other people's text. Drop control characters so they can't drive the terminal.
const safe = (v) => String(v ?? "").replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ");

async function keygen() {
  if (existsSync(PRIVATE)) fail(`You already have a key: ${PRIVATE}\nA new one could not open answers sent to the old one.`);
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const priv = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const { kty, crv, x, y } = priv;
  mkdirSync(HOME, { recursive: true, mode: 0o700 });
  writeFileSync(PRIVATE, JSON.stringify({ kty, crv, x, y, d: priv.d }), { mode: 0o600, flag: "wx" });
  chmodSync(PRIVATE, 0o600);
  writeFileSync(PUBLIC, `// Encrypts answers. It can't open them, so it is safe to publish.\nexport default ${JSON.stringify({ kty, crv, x, y }, null, 2)};\n`);
  console.log(`Private key: ${PRIVATE}\nBack it up somewhere safe. Without it, nobody can open the answers.`);
}

function markdown(data) {
  const lines = [`# Setup feedback from ${safe(data.name)}`, "", `Sent ${safe(data.date)}`, ""];
  for (const { question, answer } of data.answers ?? []) {
    lines.push(`## ${safe(question).replace(/\n/g, " ")}`, "", safe(answer) || "(no answer)", "");
  }
  return lines.join("\n");
}

const args = process.argv.slice(2);
if (args[0] === "keygen") {
  await keygen();
} else {
  const at = args.indexOf("--save");
  const folder = at >= 0 ? args.splice(at, 2)[1] : null;
  if (!args.length || (at >= 0 && !folder)) fail("Usage: node feedback/read.mjs <file> [--save <folder>]");
  if (!existsSync(PRIVATE)) fail("No private key on this computer. Copy it from your backup.");
  const key = JSON.parse(readFileSync(PRIVATE, "utf8"));
  let failed = false;
  for (const file of args) {
    try {
      const text = markdown(await open(key, readFileSync(file, "utf8")));
      console.log(text);
      if (folder) {
        mkdirSync(folder, { recursive: true, mode: 0o700 });
        const out = join(folder, `${basename(file).replace(/\.[^.]*$/, "")}.md`);
        if (existsSync(out)) throw new Error(`${out} already exists, so it was not replaced.`);
        writeFileSync(out, text, { mode: 0o600 });
        console.log(`Saved: ${out}`);
      }
    } catch (e) { failed = true; console.error(`${file}: ${e.message}`); }
  }
  process.exit(failed ? 1 : 0);
}
