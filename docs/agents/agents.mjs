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
