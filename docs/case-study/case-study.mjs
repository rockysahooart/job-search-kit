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

// Copy the setup prompt.
const copy = $('copy');
const prompt = document.querySelector('.prompt pre');
copy.hidden = false;
copy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(prompt.textContent);
    $('copied').textContent = 'Copied. Paste it into your agent.';
  } catch {
    getSelection().selectAllChildren(prompt);
    $('copied').textContent = 'Selected. Press Ctrl+C, or Command+C on a Mac.';
  }
});

// Contents menu: mark the current chapter, and close after a choice.
const menu = $('menu');
const links = [...menu.querySelectorAll('nav a')];
const chapters = links.map(a => document.querySelector(a.hash));
menu.addEventListener('toggle', () => {
  if (!menu.open) return;
  const here = chapters.findLastIndex(c => c.getBoundingClientRect().top < innerHeight / 2);
  links.forEach((a, i) => (i === here ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
});
menu.addEventListener('click', e => { if (e.target.closest('nav a')) menu.open = false; });
document.addEventListener('click', e => { if (!menu.contains(e.target)) menu.open = false; });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary').focus(); }
});
