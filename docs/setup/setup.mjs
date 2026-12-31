import { seal } from "./crypto.mjs";
import { clean, hidden, madeUpName } from "./privacy.mjs";
import publicKey from "./public-key.mjs";
import inbox from "./inbox.mjs";

const $ = (id) => document.getElementById(id);
const all = (find, from = document) => [...from.querySelectorAll(find)];
const form = $("form"), done = $("done"), sealed = $("sealed"), error = $("error"), status = $("status");
const steps = all(".step").map((s) => s.id);
const STORE = "job-search-kit-setup"; // this tab only
const REACHED = ["Step 1, sharing my resume", "Step 2, seeing my dashboard", "Step 3, approving the basics", "Step 4, applying together"];
let unsent = false;
let delivered = false; // sent, and not changed since
let name = "";

// Notes stay in the tab, so a refresh doesn't lose them.
const fields = () => all("[data-q] textarea, [data-q] input", form);
function save() {
  const values = {};
  for (const f of fields()) {
    if (f.type === "radio") { if (f.checked) values[f.name] = f.value; } else if (f.value) values[f.id] = f.value;
  }
  try { sessionStorage.setItem(STORE, JSON.stringify({ name, values })); } catch { /* private windows may refuse */ }
}
function load() {
  let kept = {};
  try { kept = JSON.parse(sessionStorage.getItem(STORE)) ?? {}; } catch { /* start fresh */ }
  name = kept.name || madeUpName();
  for (const f of fields()) {
    const v = kept.values?.[f.type === "radio" ? f.name : f.id];
    if (f.type === "radio") f.checked = v === f.value; else f.value = v ?? "";
  }
  unsent = Object.keys(kept.values ?? {}).length > 0;
  $("name").textContent = name;
}

function show(id, focus = true) {
  if (!steps.includes(id)) id = steps[0];
  const over = id === "send" && delivered;
  done.hidden = !over;
  form.hidden = over;
  for (const s of steps) $(s).classList.toggle("now", s === id);
  for (const a of all("nav a")) a.dataset.go === id ? a.setAttribute("aria-current", "step") : a.removeAttribute("aria-current");
  if (id === "send" && !over) preview();
  if (focus) { scrollTo(0, 0); $(over ? "done-title" : `${id}-title`).focus({ preventScroll: true }); }
}
const go = (id) => { if (location.hash.slice(1) === id) show(id); else location.hash = id; };

function answers() {
  const hide = hidden($("hide").value);
  return all("[data-q]", form).map((q) => {
    const picked = q.querySelector("input:checked")?.value;
    const box = q.querySelector("textarea, input[type=text]");
    const typed = box && (!box.closest(".other") || picked === "Another one") ? box.value.trim() : "";
    return {
      id: q.dataset.q,
      question: q.querySelector("legend, label").textContent.trim(),
      answer: [picked, clean(typed, hide)].filter(Boolean).join(": "),
    };
  }).filter((a) => a.answer);
}

const today = () => {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
};
const contents = () => ({ version: 2, name, date: today(), answers: answers() });

function preview() {
  const data = contents(), box = $("preview");
  const line = (text, className) => {
    const p = document.createElement("p");
    if (className) p.className = className;
    for (const part of text.split(/(\[[a-z ]*removed\])/)) {
      if (/^\[[a-z ]*removed\]$/.test(part)) {
        const m = document.createElement("mark");
        m.textContent = part;
        p.append(m);
      } else p.append(part);
    }
    return p;
  };
  box.replaceChildren(line(`${data.name}, ${data.date}`));
  for (const a of data.answers) {
    const pair = document.createElement("div");
    pair.append(line(a.question, "asked"), line(a.answer));
    box.append(pair);
  }
  if (!data.answers.length) box.append(line("You haven't written any feedback yet."));
  $("checked").checked = false;
  error.textContent = "";
}

document.documentElement.classList.add("js");
load();
show(location.hash.slice(1), false);

addEventListener("hashchange", () => show(location.hash.slice(1)));
addEventListener("beforeunload", (event) => { if (unsent) event.preventDefault(); });
form.addEventListener("input", (event) => {
  if (event.target.id === "hide") return preview();
  if (event.target.id === "checked") { error.textContent = ""; return; }
  unsent = true;
  delivered = false;
  save();
});
for (const b of all("button[data-go]")) b.addEventListener("click", () => go(b.dataset.go));
for (const b of all("button[data-stop]")) {
  b.addEventListener("click", () => {
    all('[name="reached"]').forEach((r) => { r.checked = r.value === REACHED[b.dataset.stop - 1]; });
    unsent = true;
    delivered = false;
    save();
    go("finish");
  });
}
$("rename").addEventListener("click", () => { name = madeUpName(); delivered = false; $("name").textContent = name; save(); });

async function copy(text, box, say, message) {
  try {
    await navigator.clipboard.writeText(text);
    say.textContent = message;
    return true;
  } catch {
    getSelection().selectAllChildren(box);
    if (box.select) { box.focus(); box.select(); }
    say.textContent = "Your browser blocked copying. The text is selected, so copy it yourself.";
    return false;
  }
}
$("copy-prompt").addEventListener("click", () =>
  copy($("prompt").textContent, $("prompt"), $("prompt-status"), "Copied. Paste it into your agent."));

// Enter in a text box shouldn't jump to the end.
form.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && event.target.matches("input[type=text]")) event.preventDefault();
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = contents();
  if (!data.answers.length) { error.textContent = "Answer at least one question first."; return; }
  if (!$("checked").checked) { error.textContent = "Read what will be sent, then tick the box."; return; }
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    sealed.value = await seal(publicKey, data);
  } catch {
    error.textContent = "This browser couldn't encrypt your feedback. Try an up-to-date Chrome, Edge, Firefox or Safari.";
    button.disabled = false;
    return;
  }
  error.textContent = "Sending…";
  const ok = await send();
  error.textContent = "";
  button.disabled = false;
  finished(ok);
});

// Only the encrypted text goes out, and only from here.
async function send() {
  try {
    const answer = await fetch(inbox, {
      method: "POST", body: sealed.value, headers: { "Content-Type": "text/plain" },
      credentials: "omit", signal: AbortSignal.timeout(20000),
    });
    return answer.ok;
  } catch {
    return false;
  }
}

function finished(ok) {
  if (ok) { unsent = false; delivered = true; }
  $("done-title").textContent = ok ? "Your feedback was sent" : "Your feedback didn't send";
  $("done-text").textContent = ok
    ? "Thank you for helping. It was encrypted before it left your browser, and only I can open it. You can close this page."
    : "It's encrypted and still here. Try again, or download the file and send it to me the same way you got the link to this page.";
  $("by-hand").hidden = ok;
  $("share").hidden = !navigator.canShare?.({ files: [file()] });
  status.textContent = "";
  form.hidden = true;
  done.hidden = false;
  scrollTo(0, 0);
  $("done-title").focus({ preventScroll: true });
}
$("retry").addEventListener("click", async () => {
  $("retry").disabled = true;
  status.textContent = "Sending…";
  const ok = await send();
  $("retry").disabled = false;
  finished(ok);
  if (!ok) status.textContent = "It still didn't send. Download the file instead.";
});

const file = () => new File([sealed.value], `${name.toLowerCase().replaceAll(" ", "-")}.txt`, { type: "text/plain" });
const sent = (message) => { unsent = false; status.textContent = message; };

$("download").addEventListener("click", () => {
  const f = file(), link = document.createElement("a");
  link.href = URL.createObjectURL(f);
  link.download = f.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  sent(`Downloaded ${f.name}. Now send it to me.`);
});
$("share").addEventListener("click", async () => {
  try {
    await navigator.share({ files: [file()] });
    sent("Shared. Thank you for helping.");
  } catch (e) {
    if (e.name !== "AbortError") status.textContent = "Sharing didn't work here. Download the file instead.";
  }
});
$("copy").addEventListener("click", async () => {
  if (await copy(sealed.value, sealed, status, "Copied. Paste all of it into a message to me.")) unsent = false;
});
$("edit").addEventListener("click", () => { sealed.value = ""; unsent = true; delivered = false; go("finish"); });
$("clear").addEventListener("click", () => {
  if (unsent && !confirm("You haven't sent your feedback yet. Clear it anyway?")) return;
  try { sessionStorage.removeItem(STORE); } catch { /* nothing kept */ }
  sealed.value = "";
  $("hide").value = "";
  load();
  save();
  unsent = false;
  delivered = false;
  history.replaceState(null, "", location.pathname);
  show(steps[0]);
});

// The PDF is this page, printed: every step, with the answers written in. Nothing is uploaded.
const title = document.title;
function toPaper() {
  const said = new Map(answers().map((a) => [a.id, a.answer]));
  for (const q of all("[data-q]", form)) {
    let p = q.querySelector(".answer");
    if (!p) { p = document.createElement("p"); q.append(p); }
    p.className = said.has(q.dataset.q) ? "on-paper answer" : "on-paper answer none";
    p.textContent = said.get(q.dataset.q) ?? "No answer";
  }
  const day = new Date().toLocaleDateString("en-US", { dateStyle: "long" });
  $("paper-name").textContent = `${name}, ${day}`;
  document.title = `job-search-setup-${name.toLowerCase().replaceAll(" ", "-")}`; // browsers use it as the file name
}
function offPaper() {
  document.title = title;
  for (const p of all(".answer", form)) p.remove();
}
addEventListener("beforeprint", toPaper);
addEventListener("afterprint", offPaper);
$("create-pdf").addEventListener("click", () => {
  $("pdf-status").textContent = "";
  try { print(); } catch { $("pdf-status").textContent = "This browser couldn't open its print window. Try Chrome, Edge or Safari on a computer."; }
});
