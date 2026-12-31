import { copy } from "./guide.mjs";

const $ = (id) => document.getElementById(id);
const dialog = $("dialog"), slot = $("slot"), panels = $("panels");
const site = "https://rockysahooart.github.io/job-search-kit/";

// Without this script the setup steps are listed further down the page. With it, they open over the features.
panels.hidden = true;
let open = null, opener = null;

function show() {
  if (open) { panels.append(open); open = null; }
  const panel = [...panels.children].find((item) => `#${item.id}` === location.hash);
  if (!panel) { if (dialog.open) dialog.close(); return; }
  slot.replaceChildren(panel);
  open = panel;
  dialog.setAttribute("aria-labelledby", `${panel.id}-name`);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  panel.querySelector("h2").focus({ preventScroll: true });
}

document.querySelectorAll(".tile, .caption a").forEach((tile) => tile.addEventListener("click", (event) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  opener = tile;
  history.pushState({ tile: true }, "", tile.hash);
  show();
}));
dialog.querySelector(".close").addEventListener("click", () => dialog.close());
dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
dialog.addEventListener("close", () => {
  if (!open) return;
  panels.append(open);
  open = null;
  if (history.state?.tile) history.back(); else history.replaceState(null, "", location.pathname);
  (opener ?? document.querySelector(".all summary")).focus({ preventScroll: true });
  opener = null;
});
addEventListener("popstate", show);
show();

// Setup needs a computer. An iPad reports itself as a Mac with a touch screen.
const phone = /Android|iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);

document.querySelectorAll(".go").forEach((button) => {
  const box = button.closest(".how, .first"), status = box.querySelector(".status");
  const url = site + (box.matches(".how") ? `#${button.closest(".panel").id}` : "");
  if (phone) {
    button.textContent = "Send to my computer";
    button.href = url;
    button.setAttribute("role", "button");
    status.textContent = "Setup runs on a Mac, Windows or Linux computer. Open this page\u00a0there.";
  }
  button.addEventListener("click", async (event) => {
    if (!phone) {
      // A page can't tell whether an app opened, so say what to do either way.
      setTimeout(() => {
        status.innerHTML = 'Nothing opened? <a href="https://claude.com/download">Get the Claude app</a>, sign in, then press the button&nbsp;again.';
      }, 1200);
      return;
    }
    event.preventDefault();
    if (navigator.share) {
      try { await navigator.share({ title: document.title, url }); return; } catch (error) { if (error.name === "AbortError") return; }
    }
    status.textContent = (await copy(url)) ? "Link copied. Send it to yourself, then open it on your\u00a0computer." : `On your computer, open ${url}`;
  });
});
if (phone) document.querySelector(".get").hidden = true;

const still = matchMedia("(prefers-reduced-motion: reduce)");

function toggle(button, paused) {
  button.classList.toggle("paused", paused);
  button.setAttribute("aria-label", `${paused ? "Play" : "Pause"} ${button.dataset.what}`);
}

// The strip of agents
const belt = document.querySelector(".belt"), beltToggle = document.querySelector(".belt-toggle");
beltToggle.addEventListener("click", () => toggle(beltToggle, belt.classList.toggle("paused")));

// The features turn around the logo, one step at a time
const carousel = document.querySelector(".carousel"), ring = carousel.querySelector(".ring"), cards = [...ring.children];
const caption = carousel.querySelector(".caption"), ringToggle = carousel.querySelector(".ring-toggle");
let step = 0, playing = !still.matches, seen = false, resting = false;

function turn(to) {
  step = to;
  const at = ((step % cards.length) + cards.length) % cards.length, id = cards[at].dataset.id;
  const tile = document.querySelector(`.tile[href="#${id}"]`);
  ring.style.setProperty("--turn", `${-step * 360 / cards.length}deg`);
  caption.querySelector("h3").innerHTML = tile.querySelector("h3").innerHTML;
  caption.querySelector("p").innerHTML = tile.querySelector("p").innerHTML;
  caption.querySelector("a").hash = `#${id}`;
}
function play(on) {
  playing = on;
  toggle(ringToggle, !on);
  caption.setAttribute("aria-live", on ? "off" : "polite");
}
carousel.querySelector(".controls").hidden = false;
carousel.querySelector(".back").addEventListener("click", () => { play(false); turn(step - 1); });
carousel.querySelector(".on").addEventListener("click", () => { play(false); turn(step + 1); });
ringToggle.addEventListener("click", () => play(!playing));
cards.forEach((card, i) => card.addEventListener("click", () => {
  const n = cards.length, away = ((i - step) % n + n) % n;
  play(false);
  turn(step + (away > n / 2 ? away - n : away));
}));
carousel.addEventListener("pointerenter", () => { resting = true; });
carousel.addEventListener("pointerleave", () => { resting = false; });
carousel.classList.add("apart");
new IntersectionObserver(([entry]) => {
  seen = entry.isIntersecting;
  if (seen) carousel.classList.remove("apart"); // the features gather around the logo the first time you see them
}, { threshold: 0.35 }).observe(carousel.querySelector(".stage"));
play(playing);
setInterval(() => {
  if (playing && seen && !resting && !dialog.open && !document.hidden && !caption.contains(document.activeElement)) turn(step + 1);
}, 3200);
