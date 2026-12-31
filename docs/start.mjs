const $ = (id) => document.getElementById(id);
const dialog = $("dialog"), slot = $("slot"), panels = $("panels");
const site = "https://rockysahooart.github.io/job-search-kit/";

// Without this script the setup steps are listed further down the page. With it, they open over the features.
panels.hidden = true;
let open = null;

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

document.querySelectorAll(".tile").forEach((tile) => tile.addEventListener("click", (event) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  history.pushState({ tile: true }, "", tile.hash);
  show();
}));
dialog.querySelector(".close").addEventListener("click", () => dialog.close());
dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
dialog.addEventListener("close", () => {
  if (!open) return;
  const tile = document.querySelector(`.tile[href="#${open.id}"]`);
  panels.append(open);
  open = null;
  if (history.state?.tile) history.back(); else history.replaceState(null, "", location.pathname);
  tile.focus({ preventScroll: true });
});
addEventListener("popstate", show);
show();

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

// Setup needs a computer. An iPad reports itself as a Mac with a touch screen.
const phone = /Android|iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);

document.querySelectorAll(".go").forEach((button) => {
  const box = button.closest(".how, .start > div"), status = box.querySelector(".status");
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

$("copy").addEventListener("click", async () => {
  $("copied").textContent = (await copy($("prompt").textContent)) ? "Copied." : "Select the text above and copy it.";
});
