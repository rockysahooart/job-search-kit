import { fitAll } from "../guide.mjs";

// Without this script every agent is listed. With it, you see the one you choose.
const agents = [...document.querySelectorAll(".agent")], links = [...document.querySelectorAll(".picks a")];
function show(focus) {
  const chosen = agents.find((a) => `#${a.id}` === location.hash) ?? agents[0];
  agents.forEach((a) => { a.hidden = a !== chosen; });
  links.forEach((l) => { if (l.hash === `#${chosen.id}`) l.setAttribute("aria-current", "true"); else l.removeAttribute("aria-current"); });
  fitAll();
  if (focus) chosen.querySelector("h2").focus({ preventScroll: true });
}
links.forEach((link) => link.addEventListener("click", (event) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  history.pushState(null, "", link.hash);
  show(true);
}));
addEventListener("popstate", () => show(false));
show(false);

// The setup animation. The drawing starts finished, so it still makes sense if this never runs.
const flow = document.querySelector(".flow"), toggle = flow.querySelector(".flow-toggle"), caption = flow.querySelector(".now-step");
const names = [...flow.querySelectorAll(".flow-steps li")].map((li) => li.textContent);
const still = matchMedia("(prefers-reduced-motion: reduce)");
let step = 0, timer, paused = false, seen = false;
function draw() {
  names.forEach((_, i) => flow.classList.toggle(`s${i + 1}`, i < step));
  caption.textContent = names[Math.max(step - 1, 0)];
}
function play() {
  clearTimeout(timer);
  const moving = !still.matches;
  flow.classList.toggle("playing", moving);
  toggle.hidden = caption.hidden = !moving;
  if (!moving) step = names.length;
  draw();
  if (!moving || paused || !seen || document.hidden) return;
  timer = setTimeout(() => { step = (step + 1) % (names.length + 1); play(); }, step === names.length ? 2200 : step ? 1200 : 500);
}
toggle.addEventListener("click", () => {
  paused = !paused;
  toggle.classList.toggle("paused", paused);
  toggle.setAttribute("aria-label", paused ? "Play the animation" : "Pause the animation");
  play();
});
new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; play(); }).observe(flow);
document.addEventListener("visibilitychange", play);
still.addEventListener("change", play);
