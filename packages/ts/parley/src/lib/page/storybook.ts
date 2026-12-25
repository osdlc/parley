/** Storybook frames and screenshots: probing each Storybook, then loading frames one at a time. */

import { ctl } from './icons.ts'

/** Frames, screenshots, option cards and the Storybook banner. */
export const STORYBOOK_CSS = `\
/* media: Storybook frames and screenshots on a question, an option or a story block */
.media { display: flex; flex-wrap: wrap; gap: 10px; margin: 6px 0 8px; }
.media > .frame { flex: 1 1 280px; min-width: 0; }
.frame { border: 1px solid var(--line); border-radius: var(--radius); background: var(--pane); overflow: hidden; }
.frame-bar { display: flex; align-items: center; gap: 8px; padding: 4px 8px; font-size: 11.5px; color: var(--muted); border-bottom: 1px solid var(--line); }
.frame-bar .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.frame-bar button { padding: 1px 6px; font-size: 11px; border: 1px solid var(--line-strong); border-radius: var(--radius-sm); background: var(--pane); cursor: pointer; }
.stage-fit { position: relative; width: 100%; overflow: hidden; background: var(--bg); }
.stage-fit iframe { position: absolute; top: 0; left: 0; border: 0; transform-origin: 0 0; background: #fff; }
.stage-fit .frame-wait { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 12px; color: var(--muted); }
.frame-missing { padding: 12px; font-size: 12px; color: var(--muted); }
.frame.shot .fig { border: 0; border-radius: 0; position: relative; }
.frame video { display: block; width: 100%; }
.opts-side { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 10px; }
.opt-card { border: 1px solid var(--line); border-radius: var(--radius); padding: 6px 10px; background: var(--pane); }
.opt-card:has(input:checked) { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.story-cap { font-size: 12.5px; color: var(--muted); }
.sb-banner { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.sb-banner code { background: transparent; }
.lightbox iframe.lb-frame { display: block; border: 0; background: #fff; width: min(1440px, calc(100vw - 100px)); height: calc(100vh - 120px); }
`

/** Fitting, queueing and probing frames. */
export const STORYBOOK_JS = `\
  // ---- Storybook frames: probe each Storybook once, then load frames one at a time. A dev server
  // serves each story as hundreds of modules; several frames at once exhaust the request pool.
  function fit(stage) {
    const f = $('iframe', stage); if (!f) return;
    const w = Number(stage.dataset.w) || 1440; const h = Number(stage.dataset.h) || 480;
    const scale = Math.min(1, stage.clientWidth / w);
    f.style.width = w + 'px'; f.style.height = h + 'px'; f.style.transform = 'scale(' + scale + ')';
  }
  const fitter = 'ResizeObserver' in window ? new ResizeObserver((es) => es.forEach((e) => fit(e.target))) : null;
  $$('.stage-fit').forEach((s) => { fit(s); if (fitter) fitter.observe(s); });
  const down = new Set();
  const queue = [];
  let loading = null; // the frame loading now
  function enqueue(f) { if (f.dataset.queued || f.src) return; f.dataset.queued = '1'; queue.push(f); pump(); }
  function pump() {
    if (loading) return;
    const f = queue.shift(); if (!f) return;
    if (!f.isConnected) { pump(); return; }
    const base = f.closest('[data-story-base]').dataset.storyBase;
    if (down.has(base)) { delete f.dataset.queued; pump(); return; }
    loading = f;
    const done = () => { if (loading !== f) return; loading = null; f.onload = null; pump(); };
    f.onload = done; setTimeout(done, 15000);
    f.src = f.dataset.src;
  }
  /** Forget frames a swap removed: a detached frame never fires load, so it would hold the queue. */
  function dropDetachedFrames() {
    for (let i = queue.length - 1; i >= 0; i--) if (!queue[i].isConnected) queue.splice(i, 1);
    if (loading && !loading.isConnected) { loading.onload = null; loading = null; }
  }
  /** Frames to load: those not tucked inside a closed disclosure. A disclosure loads its own on open. */
  function queueVisible(root) { $$('.stage-fit iframe[data-src]', root).forEach((f) => { const d = f.closest('details'); if (!d || d.open) enqueue(f); }); }
  document.addEventListener('toggle', (e) => { if (e.target.tagName === 'DETAILS' && e.target.open) { queueVisible(e.target); $$('.stage-fit', e.target).forEach(fit); } }, true);
  function showDown() {
    const b = $('#sb-banner'); if (!b) return;
    b.hidden = !down.size; if (!down.size) return;
    const hint = DATA.storybookStart ? ' Start it with <code>' + esc(DATA.storybookStart) + '</code>, then' : ' Start it, then';
    b.innerHTML = 'Storybook is not answering at ' + [...down].map((u) => '<code>' + esc(u) + '</code>').join(', ') + '.' + hint + ' <button type="button" class="quiet" id="sb-retry" title="Retry">${ctl('undo', 'Retry')}</button>';
  }
  async function probe() {
    const bases = [...new Set($$('[data-story-base]').map((el) => el.dataset.storyBase))];
    for (const base of bases) {
      let ok = true;
      if (server) { try { const r = await fetch(BASE + '/storybook?url=' + encodeURIComponent(base)); const j = await r.json(); ok = j.ok || j.local === false; } catch {} }
      if (ok) down.delete(base); else down.add(base);
    }
    showDown(); queueVisible(document);
  }
  document.addEventListener('click', (e) => { if (e.target.closest('#sb-retry')) probe(); });

`
