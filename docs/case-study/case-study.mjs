const $ = id => document.getElementById(id);

// Chance of at least one interview, at 32 interviews per 1,000 applications.
const sent = $('sent');
const show = () => {
  const chance = Math.round((1 - 0.968 ** sent.value) * 100);
  $('nn').textContent = sent.value;
  $('pc').textContent = `${chance}%`;
  sent.setAttribute('aria-valuetext', `${sent.value} applications, ${chance}% chance`);
};
sent.addEventListener('input', show);
show();

// The bar at the top shows which part you are in.
const nav = document.querySelector('.top nav');
const links = [...nav.children];
const parts = links.map(a => document.querySelector(a.hash));
let current;
const mark = () => {
  const i = parts.findIndex(p => {
    const r = p.getBoundingClientRect();
    return r.top <= innerHeight / 2 && r.bottom > innerHeight / 2;
  });
  if (i === current) return;
  current = i;
  links.forEach((a, n) => (n === i ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
  if (i >= 0) nav.scrollLeft = links[i].offsetLeft - nav.offsetLeft - (nav.clientWidth - links[i].offsetWidth) / 2;
};
addEventListener('scroll', mark, { passive: true });
addEventListener('resize', mark);
mark();
