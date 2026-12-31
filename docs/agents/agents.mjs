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
const flow = document.querySelector(".flow"), toggle = flow.querySelector(".flow-toggle"), caption = flow.querySelector(".now-step"), hand = flow.querySelector(".hand"), tap = flow.querySelector(".tap");
const steps = [...flow.querySelectorAll(".flow-steps li")];
const parts = [...flow.querySelectorAll("[data-in]")].map((el) => [el, el.dataset.in.split(" ").map((range) => range.split("-").map(Number))]);
const map = document.getElementById("map");
const still = matchMedia("(prefers-reduced-motion: reduce)");
let step = 0, timer, paused = false, seen = false;
function draw() {
  parts.forEach(([el, ranges]) => el.classList.toggle("on", ranges.some(([from, to]) => step >= from && step <= to)));
  const now = steps[Math.max(step - 1, 0)], [x, y] = step ? now.dataset.hand.split(" ") : [640, 330];
  hand.style.transform = `translate(${x}px, ${y}px)`;
  caption.textContent = now.textContent;
  if (step && "tap" in now.dataset && !paused && !still.matches)
    tap.animate([{ transform: "scale(.3)", opacity: .9 }, { transform: "scale(1.3)", opacity: 0 }], { duration: 450, delay: 550 });
}
function play() {
  clearTimeout(timer);
  const moving = !still.matches;
  flow.classList.toggle("playing", moving);
  toggle.hidden = caption.hidden = !moving;
  if (!moving) step = steps.length;
  draw();
  if (!moving || paused || !seen || map.open || document.hidden) return;
  timer = setTimeout(() => { step = (step + 1) % (steps.length + 1); play(); }, step ? Number(steps[step - 1].dataset.ms) : 400);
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
// The six steps on one arrow. The animation waits while they are open.
document.getElementById("open-map").addEventListener("click", () => { map.showModal(); play(); });
map.querySelector(".close").addEventListener("click", () => map.close());
map.addEventListener("click", (event) => { if (event.target === map) map.close(); });
map.addEventListener("close", play);
map.querySelector(".to-agents").addEventListener("click", (event) => {
  event.preventDefault();
  map.close();
  document.getElementById("choose").scrollIntoView({ block: "center" });
  links[0].focus({ preventScroll: true });
});
