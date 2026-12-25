/**
 * Keep and Drop toggles on a document with `keep: true` (lib/keep.ts). `DATA.keep` lists the item
 * ids; each gets a pair of buttons with `aria-pressed` at the end of its node. A press saves
 * `answers.checks[id] = {state}` with the rest of the answers (the server stamps it, lib/checks.ts);
 * a press on the active button saves `unset`. The buttons are drawn by script, so a swap or another
 * reader's change redraws them from `answers`, and a static page or a document without `keep` has
 * none.
 */

export const KEEP_CSS = `\
.keep-bar{display:inline-flex;gap:4px;margin-top:6px}
.keep-bar button{padding:2px 10px;border:1px solid var(--line-strong);border-radius:999px;background:var(--pane);color:var(--muted);font-size:12px;cursor:pointer}
.keep-bar button[aria-pressed=true]{background:var(--fg);color:var(--pane);border-color:var(--fg)}
@media print{.keep-bar{display:none}}
`

/** keepToggles and setKeep. */
export const KEEP_JS = `\
  const keepOf = (id) => { const c = answers.checks && answers.checks[id]; return c && (c.state === 'keep' || c.state === 'drop') ? c.state : 'unset'; };
  /** Add the toggles that are missing and show each item's state. Run on load, after a swap and when answers move. */
  function keepToggles() {
    if (!hosted || !DATA.keep) return;
    const ids = new Set(DATA.keep);
    for (const el of $$('#left [data-node]')) {
      const id = el.dataset.node;
      if (!ids.delete(id)) continue; // the first node of an id only
      let bar = el.querySelector(':scope > .keep-bar');
      if (!bar) {
        bar = document.createElement('span'); bar.className = 'keep-bar'; bar.setAttribute('role', 'group'); bar.dataset.keepFor = id;
        bar.setAttribute('aria-label', 'Keep or drop ' + (DATA.nodeTitles[id] || id));
        for (const s of ['keep', 'drop']) {
          const b = document.createElement('button'); b.type = 'button'; b.dataset.keepSet = s; b.textContent = s === 'keep' ? 'Keep' : 'Drop'; bar.append(b);
        }
        el.append(bar);
      }
      const cur = keepOf(id);
      for (const b of bar.children) b.setAttribute('aria-pressed', String(b.dataset.keepSet === cur));
    }
  }
  function setKeep(id, state) {
    const next = keepOf(id) === state ? 'unset' : state;
    answers.checks = dict(answers.checks); answers.checks[id] = { state: next, at: new Date().toISOString() };
    keepToggles(); save();
    notice(next === 'unset' ? 'Keep or drop cleared' : next === 'keep' ? 'Kept' : 'Dropped');
  }
  // Capture: the buttons belong to the toggle, not to the item they sit in.
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('.keep-bar button');
    if (b) { e.stopPropagation(); setKeep(b.parentElement.dataset.keepFor, b.dataset.keepSet); }
  }, true);
`
