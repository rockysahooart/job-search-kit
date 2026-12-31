// Shared by the start page and the agents page: copying a prompt, and the checklists.
export async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

const fit = (box) => { box.rows = 1; box.style.height = "auto"; box.style.height = `${box.scrollHeight + 2}px`; };
export const fitAll = () => document.querySelectorAll(".paste textarea").forEach((box) => { if (box.offsetParent) fit(box); });
addEventListener("resize", fitAll);
document.fonts.ready.then(fitAll);

document.querySelectorAll("[data-copy]").forEach((button) => button.addEventListener("click", async () => {
  const box = document.getElementById(button.dataset.copy), said = button.closest(".paste").querySelector(".said");
  let done = await copy(box.value);
  if (!done) { box.focus(); box.select(); done = document.execCommand("copy"); } // older browsers
  button.classList.toggle("copied", done);
  said.textContent = done ? "Copied. Now paste it into your\u00a0agent." : "Press Ctrl+C, or Command+C on a Mac, to copy it.";
  if (!done) return;
  button.closest(".paste").parentElement.querySelector(".steps").open = true;
  if (box.id === "prompt") tick("c-copy");
}));

// Ticks stay in this browser. Nothing is sent.
const KEY = "appstream-checks";
let ticks = {};
try { ticks = JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { /* private windows may refuse */ }

function refresh(list) {
  const boxes = [...list.querySelectorAll("input")], done = boxes.filter((b) => b.checked).length;
  const next = boxes.find((b) => !b.checked);
  boxes.forEach((b) => b.closest("li").classList.toggle("now", b === next));
  const count = list.closest("details").querySelector(".count");
  count.textContent = next ? `${done} of ${boxes.length} done` : "All done";
  list.parentElement.querySelector(".reset").hidden = !done;
}
function save(list) {
  list.querySelectorAll("input").forEach((b) => { if (b.checked) ticks[b.id] = 1; else delete ticks[b.id]; });
  try { localStorage.setItem(KEY, JSON.stringify(ticks)); } catch { /* the ticks still work until the page closes */ }
  refresh(list);
}
function tick(id) {
  const box = document.getElementById(id);
  box.checked = true;
  save(box.closest(".checks"));
}
document.querySelectorAll(".checks").forEach((list) => {
  list.querySelectorAll("input").forEach((b) => { b.checked = Boolean(ticks[b.id]); });
  list.addEventListener("change", () => save(list));
  const reset = list.parentElement.querySelector(".reset");
  reset.addEventListener("click", () => {
    list.querySelectorAll("input").forEach((b) => { b.checked = false; });
    save(list);
    list.querySelector("input").focus();
  });
  refresh(list);
});
