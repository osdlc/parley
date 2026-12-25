/** The file viewer: a modal that shows a file with its comments beside it. */
import { CROP_MAX_SIDE } from '../crop.ts'
import { FILE_CSS, WIKILINK_SCRIPT } from '../file-view.ts'

/** The modal. */
export const VIEWER_HTML = `<div id="viewer" class="viewer" hidden><div class="viewer-frame" role="dialog" aria-modal="true" aria-labelledby="viewer-path">
  <div class="viewer-head"><span class="eyebrow">File</span><span id="viewer-path" class="path"></span><span class="spacer"></span><button type="button" id="viewer-toggle" class="quiet" hidden>Source</button><a id="viewer-tab" href="#" target="_blank" rel="noopener">Open in tab</a><button type="button" id="viewer-close" class="viewer-x" title="Close (Esc)">×</button></div>
  <div class="viewer-main">
    <div id="viewer-doc" class="viewer-doc"></div>
    <aside class="viewer-side" aria-label="Comments on this file">
      <div class="pane-head"><span class="eyebrow">Comments on this file <span id="viewer-count" class="viewer-count"></span></span></div>
      <p class="hint" id="viewer-note"></p>
      <div id="viewer-composer"></div>
      <div class="comments" id="viewer-comments"><ul class="comment-list"></ul></div>
      <p class="muted" id="viewer-empty">No comments on this file yet.</p>
      <form id="viewer-form" class="viewer-form"><textarea rows="3" placeholder="A comment on the whole file…" aria-label="Comment on the whole file"></textarea><div class="form-row"><span class="spacer"></span><button type="submit" class="quiet" value="draft">Save draft</button><button type="submit" class="primary" value="send"><span class="if-served">Send to agent</span><span class="if-static">Add comment</span></button></div></form>
    </aside>
  </div>
</div></div>`

/**
 * The modal, regions drawn on images and PDF pages, and the file view's token colours. This and
 * `VIEWER_JS` are marked pure: the bundle bakes in the minified page text, so it drops them.
 * Without the mark esbuild keeps them, since their `${}` parts could have side effects.
 */
export const VIEWER_CSS = /* @__PURE__ */ (() => `\
/* File viewer: the file on the left, its comments on the right */
.viewer { position: fixed; inset: 0; z-index: 40; background: rgba(0,0,0,.45); display: flex; padding: 24px; }
.viewer[hidden] { display: none; }
body.viewing { overflow: hidden; }
.viewer-frame { flex: 1; display: flex; flex-direction: column; min-width: 0; background: var(--pane); border-radius: 12px; box-shadow: var(--shadow); overflow: hidden; }
.viewer-head { display: flex; align-items: center; gap: 12px; padding: 10px 12px 10px 18px; border-bottom: 1px solid var(--line); }
.viewer-head .path { font: 12px var(--mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.viewer-head .spacer { flex: 1; }
.viewer-head a { font-size: 12.5px; white-space: nowrap; }
.viewer-x { width: 30px; height: 30px; border: 0; border-radius: 8px; background: transparent; color: var(--muted); font-size: 20px; line-height: 1; cursor: pointer; }
.viewer-x:hover { background: var(--code-bg); color: var(--fg); }
.viewer-main { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) clamp(300px, 30vw, 420px); }
.viewer-doc { overflow: auto; padding: 20px 28px 40px; }
.viewer-doc .viewer-text { max-width: 900px; margin: 0 auto; }
.viewer-doc .fileview.source { margin: 0 -28px; }
.viewer-doc.media, .viewer-doc.pdf { background: var(--code-bg); }
.viewer-side { border-left: 1px solid var(--line); overflow: auto; padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; }
.viewer-side .hint { margin: 0; }
.viewer-count { font-weight: 600; color: var(--accent); }
.viewer-form textarea { width: 100%; }
.viewer-form .form-row { display: flex; gap: 6px; margin-top: 6px; }
.viewer-form .spacer { flex: 1; }
.fileview { --hl: var(--hi); }
.stage { position: relative; width: fit-content; max-width: 100%; margin: 0 auto 18px; user-select: none; cursor: crosshair; background: var(--pane); box-shadow: 0 0 0 1px var(--line-strong); }
.pdf .stage { width: 100%; }
.stage img, .stage canvas { display: block; max-width: 100%; }
.pdf .stage canvas { width: 100%; height: auto; }
.regions { position: absolute; inset: 0; }
.region { position: absolute; border: 2px solid var(--accent); background: var(--accent-soft); border-radius: 3px; cursor: pointer; }
.region.draft { border-style: dashed; pointer-events: none; }
.region.hot, .region.flash, .region.on { background: var(--hi); border-color: var(--warn); }
.page-n { position: absolute; top: 6px; right: 8px; font: 11px var(--mono); color: var(--muted); background: var(--pane); padding: 0 5px; border-radius: 4px; }
.pdf-frame { display: block; width: 100%; height: 100%; min-height: 70vh; border: 0; }
.quote.region-chip { cursor: pointer; font-family: var(--sans); }
@media (max-width: 860px) {
  .viewer { padding: 0; }
  .viewer-main { grid-template-columns: 1fr; grid-template-rows: minmax(0, 1fr) auto; }
  .viewer-side { border-left: 0; border-top: 1px solid var(--line); max-height: 45vh; }
}
${FILE_CSS}

`)()

/**
 * Where the viewer loads pdf.js from. In 4.x the worker carries its JPEG 2000 decoder inside it, so
 * the two hashed files are all the page runs; 5.x fetches its WebAssembly decoders as separate files.
 */
export const PDFJS_BASE = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/'
/** The library module; the server's page CSP allows this one script URL. */
export const PDFJS_LIB = `${PDFJS_BASE}pdf.min.mjs`
/** The worker module, fetched by the page and started from a blob. */
export const PDFJS_WORKER = `${PDFJS_BASE}pdf.worker.min.mjs`
/** The sha384 of each file; a file that does not match does not run. */
export const PDFJS_SRI = {
  lib: 'sha384-+0ti2moQlmLN7WZHE2RHIf5lV8hHxhxEalN0il3YZceG26fUPyOkR0hp9daxk1i7',
  worker: 'sha384-ToeVvShCxKc6CEvhHeMt0Q8A06pSPDbAlngO9nokrDmh914gk/pYd0N7D0a4Lz2o',
}

/** Markdown links, the modal, region comments and PDF rendering. */
export const VIEWER_JS = /* @__PURE__ */ (() => `\
  // ---- markdown links: a .md source's View and a [[wikilink]] open the file through the server; off it, neither can
  if (!/^https?:$/.test(location.protocol)) { $$('.src-view').forEach((a) => a.remove()); $$('a.file-link').forEach((a) => a.replaceWith(a.textContent)); }
  ${WIKILINK_SCRIPT}
  // ---- file viewer: View and every /f/ link open the file in a modal over the page, its comments
  // beside it. A file's comments are ordinary comments on node "f:<path>": words selected in
  // markdown or code carry a TextQuoteSelector, a box dragged on an image or a PDF page carries a
  // FragmentSelector (xywh=percent, plus page= on a PDF), and a general comment carries none.
  // Modifier-clicks and "Open in tab" still open the plain /f/ page.
  resolveWikilinks(document);
  const viewer = $('#viewer'); const vdoc = $('#viewer-doc');
  const MEDIA = /[.](png|jpe?g|gif|webp|avif|svg)$/i;
  const PDFJS = ${JSON.stringify({ lib: PDFJS_LIB, worker: PDFJS_WORKER, sri: PDFJS_SRI })};
  let vpath = null, vview = '';
  let beforeViewer = null; // scroll, conversation pane, selected node and focus as they were when the viewer opened
  const fileNode = (p) => 'f:' + p;
  const isRegion = (c) => !!c.selector && c.selector.type === 'FragmentSelector';
  function regionOf(c) {
    const m = /(?:page=([0-9]+)&)?xywh=percent:([0-9.]+),([0-9.]+),([0-9.]+),([0-9.]+)/.exec(c.selector.value || '');
    return m && { page: m[1] ? Number(m[1]) : 0, x: +m[2], y: +m[3], w: +m[4], h: +m[5] };
  }
  function regionLabel(c) { const g = regionOf(c); return 'Region' + (g && g.page ? ' on page ' + g.page : ''); }
  function fileOfHref(href) {
    try { const u = new URL(href, location.href); if (u.origin !== location.origin || !u.pathname.startsWith(BASE + '/f/')) return null; return { path: decodeURIComponent(u.pathname.slice(BASE.length + 3)), hash: u.hash, view: u.searchParams.get('view') || '' }; } catch { return null; }
  }
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest('a[href]'); if (!a || a.id === 'viewer-tab') return;
    const f = fileOfHref(a.getAttribute('href')); if (!f) return;
    e.preventDefault(); e.stopPropagation(); openViewer(f.path, f.hash, f.view);
  }, true);
  // History: opening the viewer pushes one entry whose state names the file (so Forward and a
  // reload reopen it); opening another file replaces that state. Closing pops the entry. Back pops
  // it too, and the popstate handler closes the viewer.
  const viewerState = () => { try { return history.state && history.state.parleyViewer || null; } catch { return null; } };
  function recordEntry(path, hash, view) {
    const st = { parleyViewer: { path, hash: hash || '', view: view || '' } };
    try { if (viewerState()) history.replaceState(st, '', location.href); else history.pushState(st, '', location.href); } catch {}
  }
  let afterPop = null; // a page node to select once the close's history.back() has landed
  async function openViewer(path, hash, view) {
    if (viewer.hidden) {
      beforeViewer = { ...scrollState(), selected, focus: document.activeElement };
    }
    recordEntry(path, hash, view);
    vpath = path; vview = view || '';
    const lines = /^#L([0-9]+)(?:-L([0-9]+))?$/.exec(hash || '');
    const md = /[.]md$/i.test(path);
    if (lines && md) vview = 'source'; // a line range means lines, not the rendered page
    $('#viewer-path').textContent = path;
    $('#viewer-tab').href = BASE + '/f/' + encPath(path) + (vview ? '?view=' + vview : '') + (hash || '');
    const toggle = $('#viewer-toggle'); toggle.hidden = !md; toggle.textContent = vview === 'source' ? 'Rendered' : 'Source';
    viewer.hidden = false; body.classList.add('viewing'); hideAnno(); $('#viewer-close').focus({ preventScroll: true });
    vdoc.className = 'viewer-doc'; vdoc.innerHTML = '<p class="muted">Loading…</p>'; $('#viewer-note').textContent = '';
    renderComments();
    if (MEDIA.test(path)) {
      vdoc.classList.add('media');
      vdoc.innerHTML = '<div class="stage" data-page="0"><img src="' + BASE + '/f/' + encPath(path) + '" alt="' + esc(path) + '" draggable="false"><div class="regions"></div></div>';
      $('#viewer-note').textContent = 'Drag on the image to comment on a region.';
      $('img', vdoc).addEventListener('load', () => renderComments());
    } else if (/[.]pdf$/i.test(path)) {
      await showPdf(path);
    } else {
      let html = null, err = '';
      try { const r = await fetch(BASE + '/f/' + encPath(path) + '?part=body' + (vview === 'source' ? '&view=source' : '')); if (r.ok) html = await r.text(); else err = await r.text(); } catch (x) { err = String(x); }
      if (vpath !== path) return;
      vdoc.innerHTML = html !== null ? '<div class="viewer-text" data-node="' + esc(fileNode(path)) + '">' + html + '</div>' : '<p class="muted">' + esc(err || 'Could not load the file.') + '</p>';
      resolveWikilinks(vdoc, path.replace(/[^/]*$/, ''));
      $('#viewer-note').textContent = html !== null ? 'Select words to comment on them.' : '';
      if (lines) {
        const a = +lines[1], b = +(lines[2] || lines[1]);
        for (let n = a; n <= b; n++) vdoc.querySelector('#L' + n)?.classList.add('hl');
        vdoc.querySelector('#L' + a)?.scrollIntoView({ block: 'center' });
      }
      renderComments();
    }
  }
  /** Close the viewer and restore the page. If node is given, select it afterwards. */
  function closeViewer(node) {
    if (viewer.hidden) return;
    const entry = !!viewerState(); // our entry is current: pop it (once, the viewer is hidden now)
    const before = beforeViewer; beforeViewer = null;
    viewer.hidden = true; body.classList.remove('viewing'); vdoc.innerHTML = ''; vpath = null; hideAnno(); if (composer.closest('#viewer')) closeComposer(true); renderComments();
    if (before) {
      if (selected !== before.selected) {
        select(before.selected, { from: 'none' });
        try { history.replaceState(history.state, '', before.selected ? '#' + before.selected : location.pathname + location.search); } catch {}
      }
      applyScroll(before);
      try { if (before.focus && before.focus.isConnected) before.focus.focus({ preventScroll: true }); else if (document.activeElement) document.activeElement.blur(); } catch {}
    }
    if (!node) { if (entry) history.back(); return; }
    // select() rewrites the URL, so on a popped entry it waits for the pop.
    if (entry) { afterPop = node; history.back(); } else select(node);
  }
  // Back (or Forward) landed: an entry without our state closes an open viewer; one with it opens the viewer.
  window.addEventListener('popstate', () => {
    const st = viewerState();
    if (st && viewer.hidden) openViewer(st.path, st.hash, st.view);
    else if (!st && !viewer.hidden) closeViewer();
    if (!st && afterPop) { const id = afterPop; afterPop = null; select(id); }
  });
  // A # link in the file: an id in the file scrolls the file (it wins over a page node with the same id); a page node closes the viewer and selects it; any other id does nothing. None adds an entry.
  vdoc.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    let id = ''; try { id = decodeURIComponent(a.getAttribute('href').slice(1)); } catch {}
    if (!id) return;
    // A link within the file scrolls the file; the browser's own jump would add an entry that popstate reads as Back.
    const inFile = vdoc.querySelector('[id="' + CSS.escape(id) + '"]');
    if (inFile) { e.preventDefault(); inFile.scrollIntoView(); return; }
    e.preventDefault();
    if (DATA.sectionOf[id] || id === DATA.doc) closeViewer(id);
  });
  // pdf.js comes from a CDN on first use, each file checked against its pinned hash: the library is
  // a module script with an integrity attribute, and the worker is fetched with one and started
  // from a blob. When either cannot load, the browser's own viewer shows the PDF in a frame and only
  // general comments are possible.
  // One load runs at a time: a timeout stops the wait, not the load, and a retry joins it, so
  // only one worker is ever started. A load that fails is dropped so the next open tries again.
  let pdfjs = null;
  function loadPdfJs() {
    if (!pdfjs) { pdfjs = pdfJsLoad(); pdfjs.catch(() => { pdfjs = null; }); }
    return Promise.race([pdfjs, new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), 8000))]);
  }
  async function pdfJsLoad() {
    const lib = window.pdfjsLib || await new Promise((res, rej) => {
      const s = document.createElement('script'); s.type = 'module'; s.src = PDFJS.lib; s.integrity = PDFJS.sri.lib; s.crossOrigin = 'anonymous';
      s.onload = () => window.pdfjsLib ? res(window.pdfjsLib) : rej(new Error('no pdfjsLib'));
      s.onerror = () => rej(new Error('blocked'));
      document.head.appendChild(s);
    });
    const r = await fetch(PDFJS.worker, { integrity: PDFJS.sri.worker });
    if (!r.ok) throw new Error('worker: ' + r.status);
    const src = URL.createObjectURL(new Blob([await r.text()], { type: 'text/javascript' }));
    lib.GlobalWorkerOptions.workerPort = new Worker(src, { type: 'module' });
    return lib;
  }
  async function showPdf(path) {
    const url = BASE + '/f/' + encPath(path);
    vdoc.classList.add('pdf');
    try {
      const lib = await loadPdfJs();
      // No eval: pdf.js would otherwise compile parts of the PDF into JavaScript, the path CVE-2024-4367 used.
      const pdf = await lib.getDocument({ url, isEvalSupported: false }).promise;
      if (vpath !== path) return;
      vdoc.innerHTML = '';
      const n = Math.min(pdf.numPages, 150); const width = Math.max(320, vdoc.clientWidth - 48); const dpr = window.devicePixelRatio || 1;
      $('#viewer-note').textContent = 'Drag on a page to comment on a region.';
      for (let p = 1; p <= n; p++) {
        const page = await pdf.getPage(p); if (vpath !== path) return;
        const vp = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * dpr });
        const stage = document.createElement('div'); stage.className = 'stage'; stage.dataset.page = String(p);
        const canvas = document.createElement('canvas'); canvas.width = vp.width; canvas.height = vp.height;
        stage.appendChild(canvas); stage.insertAdjacentHTML('beforeend', '<span class="page-n">' + p + '</span><div class="regions"></div>');
        vdoc.appendChild(stage);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
        if (p === 1 || p === n) renderComments();
      }
      if (pdf.numPages > n) vdoc.insertAdjacentHTML('beforeend', '<p class="muted">Showing the first ' + n + ' of ' + pdf.numPages + ' pages.</p>');
    } catch {
      if (vpath !== path) return;
      vdoc.innerHTML = '<iframe class="pdf-frame" src="' + url + '" title="' + esc(path) + '"></iframe>';
      $('#viewer-note').textContent = 'The PDF viewer (pdf.js) did not load, so region comments are off here; general comments still work.';
      renderComments();
    }
  }
  // The viewer's thread list and the regions drawn over the image or pages; called by renderComments.
  function renderViewer() {
    $$('a.src-view').forEach((a) => { const f = fileOfHref(a.getAttribute('href')); const n = f ? answers.comments.filter((c) => c.node === fileNode(f.path)).length : 0; a.textContent = n ? 'View · ' + n : 'View'; a.title = n ? n + ' comment' + (n === 1 ? '' : 's') + ' on this file' : 'Open in the viewer'; });
    if (!vpath) return;
    const node = fileNode(vpath); const mine = answers.comments.filter((c) => c.node === node);
    const box = $('#viewer-comments');
    const drafts = dict(); $$('.reply-form[data-reply-comment]', box).forEach((f) => { const v = $('textarea', f).value; if (v) drafts[f.dataset.replyComment] = v; });
    $('.comment-list', box).innerHTML = mine.map((c) => threadHtml(c, node)).join('');
    Object.entries(drafts).forEach(([id, v]) => { const f = $('.reply-form[data-reply-comment="' + CSS.escape(id) + '"]', box); if (f) $('textarea', f).value = v; });
    $('#viewer-empty').hidden = mine.length > 0;
    $('#viewer-count').textContent = mine.length ? String(mine.length) : '';
    $$('.regions', vdoc).forEach((r) => { r.innerHTML = ''; });
    for (const c of mine) {
      if (!isRegion(c)) continue; const g = regionOf(c); if (!g) continue;
      const layer = $('.stage[data-page="' + g.page + '"] .regions', vdoc); if (!layer) continue;
      layer.insertAdjacentHTML('beforeend', '<div class="region" data-region="' + esc(c.id) + '" title="' + esc(c.text) + '" style="left:' + g.x + '%;top:' + g.y + '%;width:' + g.w + '%;height:' + g.h + '%"></div>');
    }
  }
  // Drag a box on an image or a page; the comment form opens beside it.
  let drag = null;
  function dragRect(e, d) { const clamp = (v) => Math.max(0, Math.min(100, v)); const x1 = clamp(((e.clientX - d.r.left) / d.r.width) * 100), y1 = clamp(((e.clientY - d.r.top) / d.r.height) * 100); return { x: Math.min(d.x0, x1), y: Math.min(d.y0, y1), w: Math.abs(x1 - d.x0), h: Math.abs(y1 - d.y0) }; }
  vdoc.addEventListener('pointerdown', (e) => {
    const stage = e.target.closest('.stage'); if (!stage || e.button !== 0 || e.target.closest('.region')) return;
    e.preventDefault(); hideAnno();
    const r = stage.getBoundingClientRect(); const box = document.createElement('div'); box.className = 'region draft'; $('.regions', stage).appendChild(box);
    drag = { stage, r, box, x0: ((e.clientX - r.left) / r.width) * 100, y0: ((e.clientY - r.top) / r.height) * 100 };
    stage.setPointerCapture(e.pointerId);
  });
  vdoc.addEventListener('pointermove', (e) => { if (!drag) return; const g = dragRect(e, drag); Object.assign(drag.box.style, { left: g.x + '%', top: g.y + '%', width: g.w + '%', height: g.h + '%' }); });
  vdoc.addEventListener('pointerup', (e) => {
    if (!drag) return; const d = drag; drag = null; const g = dragRect(e, d);
    if (g.w < 1 || g.h < 1) { d.box.remove(); return; }
    const page = Number(d.stage.dataset.page); const f = (v) => Math.round(v * 100) / 100;
    const on = { node: fileNode(vpath), selector: { type: 'FragmentSelector', conformsTo: 'http://www.w3.org/TR/media-frags/', value: (page ? 'page=' + page + '&' : '') + 'xywh=percent:' + [g.x, g.y, g.w, g.h].map(f).join(',') }, el: d.box, crop: cropOf(d.stage, g) };
    openForm('', on, page ? 'Region on page ' + page : 'Region');
  });
  // The snapshot saved with a region comment: the marked part of the image or page canvas, scaled to at most CROP_MAX px on its longest side, as PNG. null when the browser cannot draw it.
  const CROP_MAX = ${CROP_MAX_SIDE};
  function cropOf(stage, g) {
    return new Promise((res) => {
      try {
        const src = $('img, canvas', stage); if (!src) return res(null);
        const nw = src.naturalWidth || src.width || src.clientWidth, nh = src.naturalHeight || src.height || src.clientHeight;
        const sx = g.x / 100 * nw, sy = g.y / 100 * nh, sw = g.w / 100 * nw, sh = g.h / 100 * nh;
        const k = Math.min(1, CROP_MAX / Math.max(sw, sh));
        const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
        c.getContext('2d').drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
        c.toBlob((b) => res(b), 'image/png');
      } catch { res(null); }
    });
  }
  // Send the snapshot; the server answers with the path it saved it under, or the comment goes without one.
  async function uploadCrop(commentId, blob) {
    try {
      // A hung server must not hold the comment back: give up after 8 s and save it without a crop.
      const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 8000);
      const r = await fetch(BASE + '/crop/' + encodeURIComponent(DATA.doc) + '/' + encodeURIComponent(commentId), { method: 'PUT', headers: { 'content-type': 'image/png' }, body: blob, signal: ac.signal }).finally(() => clearTimeout(t));
      return r.ok ? (await r.json()).path : null;
    } catch { return null; }
  }
  // A region and its thread light each other up, in the viewer and on the page's images; a click on one goes to the other.
  document.addEventListener('mouseover', (e) => {
    if (!document.querySelector('.region[data-region]')) return;
    const li = e.target.closest('li[data-comment]'); const rg = e.target.closest('.region[data-region]');
    const id = li ? li.dataset.comment : rg ? rg.dataset.region : null;
    $$('.region[data-region]').forEach((r) => r.classList.toggle('hot', r.dataset.region === id));
  });
  vdoc.addEventListener('click', (e) => { const rg = e.target.closest('.region[data-region]'); if (rg) flashThread(rg.dataset.region); });
  document.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-region-of]'); if (!chip) return;
    const rg = $$('.region[data-region="' + CSS.escape(chip.dataset.regionOf) + '"]').find((r) => r.getClientRects().length); if (!rg) return;
    rectSelect(rg.dataset.region);
    rg.scrollIntoView({ block: 'center', behavior: 'smooth' }); rg.classList.remove('flash'); void rg.offsetWidth; rg.classList.add('flash');
  });
  function flashThread(id) {
    const li = $('#viewer li[data-comment="' + CSS.escape(id) + '"]'); if (!li) return;
    li.scrollIntoView({ block: 'center', behavior: 'smooth' }); li.classList.remove('flash'); void li.offsetWidth; li.classList.add('flash');
  }
  $('#viewer-form').addEventListener('submit', (e) => {
    e.preventDefault(); const ta = $('textarea', e.target); const text = ta.value.trim(); if (!text || !vpath) return;
    const now = new Date().toISOString(); const draft = e.submitter && e.submitter.value === 'draft';
    answers.comments.push({ id: 'c' + rid(), node: fileNode(vpath), text, at: now, ...(draft ? {} : { sent: now }) });
    ta.value = ''; renderComments(); save(); if (!draft) notice(sentNote());
  });
  $('#viewer-close').addEventListener('click', () => closeViewer());
  $('#viewer-toggle').addEventListener('click', () => { if (vpath) openViewer(vpath, '', vview === 'source' ? '' : 'source'); });
  viewer.addEventListener('click', (e) => { if (e.target === viewer) closeViewer(); });
  // Capture, so an open comment form closes first and the viewer on the next Escape. The event stops here so the page's own Escape (deselect) does not also run.
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !viewer.hidden && anno.hidden && lightbox.hidden && !e.target.closest('textarea')) { e.stopPropagation(); if (!(composer.closest('#viewer') && leaveForm())) closeViewer(); } }, true);
  // A reload with the viewer open: the entry kept its state, so show the viewer again.
  { const st = viewerState(); if (st) openViewer(st.path, st.hash, st.view); }

`)()
