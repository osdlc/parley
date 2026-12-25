/**
 * The lightbox: an expand button on figures, diagrams and frames, and the overlay that shows them
 * full size. An expanded diagram fills the overlay at the size that fits it, and zooms and pans by
 * changing its SVG `viewBox`, so its text stays sharp at every zoom.
 */
import { ROOM_MQ } from './navigation.ts'

/** The overlay. */
export const LIGHTBOX_HTML = `<div class="lightbox" id="lightbox" role="dialog" aria-label="Expanded figure" hidden><button type="button" class="lb-close" title="Close (Esc)">×</button><div class="lb-body"></div></div>`

/**
 * The expand button and the overlay. On a wide screen the overlay leaves room for the conversation
 * pane (`--right-is`, its measured width), so a step picked in the expanded figure shows its comments beside it. Where the
 * pane floats, it opens on top of the overlay. `lb-open` is on the body while the
 * overlay is open.
 */
export const LIGHTBOX_CSS = /* @__PURE__ */ (() => `\
/* expand: an always-visible button that opens a figure or a diagram in a lightbox; on a diagram it sits above the drawing, not on it */
.fig, .diagram-wrap { position: relative; }
.expand, .rect-btn, .lb-bar button { border: 1px solid var(--line-strong); border-radius: var(--radius-sm); background: var(--pane); color: var(--fg); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
.expand:hover, .expand:focus-visible, .rect-btn:hover, .rect-btn:focus-visible, .lb-bar button:hover, .lb-bar button:focus-visible { background: var(--code-bg); border-color: var(--fg); }
.expand { position: absolute; top: 8px; right: 8px; width: 28px; height: 28px; z-index: 1; }
.diagram-wrap > .expand { top: 4px; right: 0; }
.lightbox { position: fixed; inset: 0 var(--line-w) 0 0; z-index: 50; background: rgba(0,0,0,.72); display: flex; align-items: center; justify-content: center; padding: 32px; cursor: zoom-out; }
.lightbox[hidden] { display: none; }
.lightbox .lb-body { max-width: 100%; max-height: 100%; overflow: auto; background: var(--pane); border-radius: var(--radius); padding: 12px; box-shadow: var(--shadow); cursor: default; }
.lightbox img { display: block; max-width: none; width: auto; height: auto; }
.lightbox svg.diagram { max-width: none; }
.lightbox .lb-cap { font-size: 12.5px; color: var(--muted); padding: 8px 2px 0; }
.lightbox .lb-close { position: absolute; top: 16px; right: 16px; width: 34px; height: 34px; border: 0; border-radius: 50%; background: var(--pane); color: var(--fg); font-size: 20px; cursor: pointer; z-index: 1; }
/* an expanded diagram: a toolbar row, then a stage the diagram fits into; zoom and pan move its viewBox */
.lightbox.lb-diagram { padding: 12px; }
.lightbox.lb-diagram .lb-body { width: 100%; height: 100%; padding: 0; display: flex; flex-direction: column; overflow: hidden; }
.lb-bar { flex: none; display: flex; align-items: center; gap: 4px; height: 46px; padding: 0 8px; border-bottom: 1px solid var(--line); }
.lb-bar button { width: 32px; height: 30px; font-size: 18px; line-height: 1; }
.lb-bar .lb-zoom { min-width: 48px; margin-left: 6px; font: 12.5px var(--sans); color: var(--fg); font-variant-numeric: tabular-nums; }
.lb-stage { flex: 1; min-height: 0; position: relative; overflow: hidden; touch-action: none; user-select: none; -webkit-user-select: none; }
.lb-stage.zoomed { cursor: grab; }
.lb-stage.zoomed.grabbing, .lb-stage.zoomed.grabbing * { cursor: grabbing; }
.lightbox .lb-stage svg.diagram { display: block; width: 100%; height: 100%; max-width: none; }
/* layout while a figure is expanded: the overlay stops at a conversation column; a floating conversation covers it from below the corner island, so the close button above the pane stays reachable */
body.lb-open.right-open:not(.floating) .lightbox { right: calc(var(--right-is, 400px) + var(--line-w)); }
@media ${ROOM_MQ} { body.lb-open.right-open.floating .lightbox { right: calc(var(--line-w) + var(--conv-w) + 6px); } }
body.lb-open.right-open .conv { z-index: 51; }
body.lb-open .anno { z-index: 52; }
body.lb-open .line { z-index: 50; } body.lb-open .line-tip { z-index: 53; }
`)()

/** Expand buttons, the overlay, and copy buttons. */
export const LIGHTBOX_JS = `\
  // ---- lightbox: every figure and diagram gets an expand button; an image opens at full size, a diagram fits the overlay
  const icon = (d) => '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>';
  const EXPAND = icon('M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9');
  function addExpand() { $$('.fig, .diagram-wrap').forEach((w) => { if ($(':scope > .expand', w)) return; const b = document.createElement('button'); b.type = 'button'; b.className = 'expand'; b.setAttribute('aria-label', w.classList.contains('fig') ? 'Expand figure' : 'Expand diagram'); b.innerHTML = EXPAND; if (w.classList.contains('fig')) w.appendChild(b); else w.prepend(b); }); }
  addExpand();
  const lightbox = $('#lightbox'); const lbBody = $('.lb-body', lightbox);
  let lbOpener = null, zv = null;
  // The page behind the overlay is inert, so Tab stays in the figure and the panel. The line works beside it: its marks take no Tab.
  const lbBehind = () => $$('header.bar, #nav-pane, .gutter, .center');
  function showLightbox(opener) { lbOpener = opener; body.classList.add('lb-open'); lbBehind().forEach((x) => { x.inert = true; }); lightbox.hidden = false; hideTip(); sideDetail(); renderRects(); drawFigurePins(); const st = $('.lb-stage', lightbox); if (st) marksRo.observe(st); $('.lb-close', lightbox).focus(); }
  const lbReset = () => { const st = $('.lb-stage', lightbox); if (st) marksRo.unobserve(st); lbBody.innerHTML = ''; zv = null; lightbox.classList.remove('lb-diagram'); };
  function openLightbox(w) {
    lbReset();
    const img = w.querySelector('img'); const svg = w.querySelector('svg.diagram');
    if (img) { const big = document.createElement('img'); big.src = img.src; big.alt = img.alt; const layer = $('.rg-layer', w);
      // Regions come along: the copy's boxes select by data-select, as a diagram's steps do.
      if (layer) { const stage = document.createElement('span'); stage.className = 'fig-stage'; const lay = layer.cloneNode(true); lay.querySelectorAll('[data-node]').forEach((n) => { n.dataset.select = n.dataset.node; n.removeAttribute('data-node'); n.tabIndex = 0; n.classList.remove('on'); }); stage.append(big, lay); lbBody.appendChild(stage); markLightbox(); } else lbBody.appendChild(big);
      const cap = w.querySelector('figcaption'); if (cap) { const c = document.createElement('div'); c.className = 'lb-cap'; c.textContent = cap.textContent; lbBody.appendChild(c); } }
    else if (svg) { const big = svg.cloneNode(true); big.setAttribute('width', '100%'); big.setAttribute('height', '100%'); // The copy's steps select by data-select, so no page query for [data-node] finds a second copy.
      big.querySelectorAll('[data-node]').forEach((n) => { n.dataset.select = n.dataset.node; n.removeAttribute('data-node'); });
      big.querySelectorAll('.on').forEach((n) => n.classList.remove('on'));
      lightbox.classList.add('lb-diagram'); lbBody.innerHTML = ZOOM_BAR; const stage = document.createElement('div'); stage.className = 'lb-stage'; stage.appendChild(big); lbBody.appendChild(stage);
      const vb = big.viewBox.baseVal; zv = { svg: big, stage, attr: big.getAttribute('viewBox'), fit: { x: vb.x, y: vb.y, w: vb.width, h: vb.height }, vb: { x: vb.x, y: vb.y, w: vb.width, h: vb.height } }; zShow();
      markLightbox(); }
    showLightbox($('.expand', w));
  }
  /** The part of the open figure a question ('q'), a thread ('t'), an item ('n') or the open comment form ('c') is on; null when it is not in it. */
  function inFigure(kind, id) {
    if (lightbox.hidden) return null;
    if (kind === 'c' && composeOn && lightbox.contains(composeOn.el)) return composeOn.el;
    const on = kind === 'c' ? formFor.node : kind === 'q' ? (QBY[id] || {}).about : kind === 't' ? (answers.comments.find((c) => c.id === id) || {}).node : kind === 'n' ? id : null;
    return on ? $('[data-select="' + CSS.escape(on) + '"]', lightbox) : null;
  }
  /** Before going to a place: its part of the open figure, or null with the figure closed, since the place is not in it. */
  function figureFor(kind, id) { const at = inFigure(kind, id); if (!at && !lightbox.hidden && kind !== 'f') closeLightbox(); return at; }
  /** Pan and zoom to a part, large enough to read, above a conversation in the lower half; flash it. */
  function showInFigure(at) {
    if (zv) {
      const r = zv.stage.getBoundingClientRect(), low = body.classList.contains('peek') ? Math.min(r.bottom, innerHeight * 0.56) : r.bottom, b = at.getBBox();
      const fit = zGeom(zv.fit).s, z = Math.min(8, Math.max(low < r.bottom ? 1.02 : 1, zv.fit.w / zv.vb.w, Math.min(1.6, r.width * 0.8 / b.width, (low - r.top) * 0.8 / b.height) / fit));
      const w = zv.fit.w / z, h = zv.fit.h / z, g = zGeom({ w, h });
      zSet({ x: b.x + b.width / 2 - ((r.left + r.right) / 2 - g.ox) / g.s, y: b.y + b.height / 2 - ((r.top + low) / 2 - g.oy) / g.s, w, h });
    } else at.scrollIntoView({ block: 'center', inline: 'center' });
    flashPlace(at);
  }
  /** The pins of the open figure's parts, at each one's top right corner. A pin's words show beside it as the line's do. */
  function drawFigurePins() {
    const stage = !lightbox.hidden && $('.lb-stage, .fig-stage', lightbox); if (!stage) return;
    let layer = $(':scope > .pins', stage); if (!layer) { layer = document.createElement('div'); layer.className = 'pins tight'; stage.appendChild(layer); }
    const sb = stage.getBoundingClientRect(), taken = new Map();
    layer.replaceChildren(...marks.flatMap((m, i) => {
      const at = inFigure(m.kind, m.id); if (!at) return [];
      const r = at.getBoundingClientRect(), k = taken.get(at) || 0; taken.set(at, k + 1);
      const pin = pinEl(m, i); pin.style.left = Math.min(r.right - sb.left - 9, sb.width - 24) - k * 22 + 'px'; pin.style.top = r.top - sb.top - 9 + 'px'; return [pin];
    }));
  }
  lightbox.addEventListener('pointerover', (e) => hotPin(e, true));
  lightbox.addEventListener('pointerout', (e) => hotPin(e, false));
  lightbox.addEventListener('click', (e) => { const b = e.target.closest('.pin'); if (b) { e.stopPropagation(); openMark(marks[b.dataset.i]); } }, true);
  function closeLightbox() { lightbox.hidden = true; hideTip(); lbReset(); sideDetail(); body.classList.remove('lb-open'); lbBehind().forEach((x) => { x.inert = false; }); if (lbOpener && lbOpener.isConnected) lbOpener.focus({ preventScroll: true }); lbOpener = null; }
  document.addEventListener('click', (e) => {
    const down = lbDown; lbDown = null;
    const x = e.target.closest('.expand'); if (x) { e.preventDefault(); e.stopPropagation(); openLightbox(x.closest('.fig, .diagram-wrap')); return; }
    const fx = e.target.closest('.frame-expand');
    if (fx) { e.preventDefault(); e.stopPropagation(); const f = $('iframe', fx.closest('.frame')); lbReset(); const big = document.createElement('iframe'); big.className = 'lb-frame'; big.src = f.src || f.dataset.src; big.title = f.title; lbBody.appendChild(big); showLightbox($('.frame-expand', fx.closest('.frame'))); return; }
    // A drag that panned is not a click; the backdrop closes only on a press and release both on it.
    if (zDragged && e.target.closest('#lightbox')) { zDragged = false; e.preventDefault(); e.stopPropagation(); return; }
    const z = e.target.closest('[data-zoom]'); if (z && zv) { e.preventDefault(); e.stopPropagation(); zKey(ZOOM_KEYS[z.dataset.zoom]); return; }
    // The backdrop closes unless the press began elsewhere (a drag that ended on it); a click with no press, such as a script's, closes.
    if (e.target.closest('.lb-close') || (e.target === lightbox && down !== false)) closeLightbox();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (lightbox.hidden) return;
    // Escape in the conversation pane is the pane's (a comment box closes itself); the figure closes from anywhere else.
    if (e.key === 'Escape') { if (!e.target.closest('#conv')) { e.stopPropagation(); closeLightbox(); } return; }
    // Zoom keys act on an expanded diagram, not while typing and not with a modifier (browser zoom and shortcuts stay). A choice keeps its arrow keys.
    const zk = zv && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e) && !(e.target.matches('input') && e.key.startsWith('Arrow')) && ZOOM_KEYS[e.key];
    if (zk) { e.preventDefault(); e.stopPropagation(); zKey(zk); return; }
    if (e.key !== 'Tab') return;
    // The panel stays usable beside the figure: Tab from the last item goes to the current section, Shift+Tab comes back.
    const items = $$('button, [tabindex="0"]', lightbox).filter((x) => x.getClientRects().length);
    const sec = selected && $('#node-' + CSS.escape(DATA.sectionOf[selected] || selected));
    if (!sec || !body.classList.contains('right-open')) return;
    const first = $('button, a[href], textarea, input, select, [tabindex="0"]', sec);
    if (!e.shiftKey && e.target === items[items.length - 1]) { e.preventDefault(); if (!sec.hasAttribute('tabindex')) sec.tabIndex = -1; sec.focus({ preventScroll: true }); }
    else if (e.shiftKey && (e.target === sec || e.target === first) && items.length) { e.preventDefault(); items[items.length - 1].focus(); }
  }, true);
  // ---- zoom: the expanded diagram's viewBox is the view. Fit is the original viewBox; zoom is fit.w / view.w, from 1 to 8.
  // The SVG fills the stage with the default xMidYMid meet, so the viewBox is drawn at one scale, centred on the shorter axis.
  function zGeom(v) { const r = zv.svg.getBoundingClientRect(); const s = Math.min(r.width / v.w, r.height / v.h); return { s, ox: r.left + (r.width - v.w * s) / 2, oy: r.top + (r.height - v.h * s) / 2 }; }
  function zShow() {
    const f = zv.fit, v = zv.vb, z = f.w / v.w;
    zv.svg.setAttribute('viewBox', z <= 1 ? zv.attr : [v.x, v.y, v.w, v.h].join(' '));
    zv.stage.classList.toggle('zoomed', z > 1); const out = $('.lb-zoom', lightbox); if (out) out.textContent = z > 1 ? Math.round(z * 100) + '%' : 'Fit';
    hideTip(); drawFigurePins();
  }
  // Set the view, clamped: zoom from fit to 8x fit, and the view keeps at least 10% of each axis on the diagram.
  function zSet(v) {
    const f = zv.fit; const w = Math.min(f.w, Math.max(f.w / 8, v.w)), h = w * f.h / f.w;
    if (w >= f.w) { zv.vb = { ...f }; zShow(); return; }
    const x = Math.min(f.x + f.w - 0.1 * w, Math.max(f.x - 0.9 * w, v.x)), y = Math.min(f.y + f.h - 0.1 * h, Math.max(f.y - 0.9 * h, v.y));
    zv.vb = { x, y, w, h }; zShow();
  }
  // Zoom to level z, keeping the diagram point under the screen point (px, py) where it is.
  function zAt(z, px, py) {
    const v = zv.vb, g = zGeom(v); const ux = v.x + (px - g.ox) / g.s, uy = v.y + (py - g.oy) / g.s;
    z = Math.min(8, Math.max(1, z)); const w = zv.fit.w / z, h = zv.fit.h / z, g2 = zGeom({ w, h });
    zSet({ x: ux - (px - g2.ox) / g2.s, y: uy - (py - g2.oy) / g2.s, w, h });
  }
  function zPan(dx, dy) { const v = zv.vb, g = zGeom(v); zSet({ ...v, x: v.x - dx / g.s, y: v.y - dy / g.s }); }
  function zCentre() { const r = zv.stage.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }
  // Each key is [zoom factor, pan x, pan y as fractions of the view]; [] is fit. The toolbar buttons name their key in data-zoom.
  const ZOOM_KEYS = { '+': [1.25], '=': [1.25], '-': [1 / 1.25], '0': [], ArrowLeft: [0, -0.1, 0], ArrowRight: [0, 0.1, 0], ArrowUp: [0, 0, -0.1], ArrowDown: [0, 0, 0.1] };
  function zKey([f, dx, dy]) {
    const v = zv.vb;
    if (f) zAt(zv.fit.w / v.w * f, ...zCentre());
    else if (dx || dy) zSet({ ...v, x: v.x + dx * v.w, y: v.y + dy * v.h });
    else zSet({ ...zv.fit });
  }
  const ZOOM_BAR = '<div role="toolbar" aria-label="Zoom" class="lb-bar">' + [['-', 'Zoom out', '−'], ['+', 'Zoom in', '+'], ['0', 'Fit to view', icon('M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10')]].map(([k, n, g]) => '<button type="button" data-zoom="' + k + '" aria-label="' + n + '" title="' + n + ' (' + k + ')">' + g + '</button>').join('') + '<span class="lb-zoom" aria-live="polite">Fit</span></div>';
  // Ctrl or Cmd + wheel (and trackpad pinch, which arrives as one) zooms at the pointer; a plain wheel pans once zoomed in.
  lightbox.addEventListener('wheel', (e) => {
    if (!zv || !e.target.closest('.lb-stage')) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
    // A mouse notch is deltaY 100; clamping the step makes it about one 1.25x step, while a pinch's small deltas stay smooth.
    if (e.ctrlKey || e.metaKey) zAt(zv.fit.w / zv.vb.w * Math.exp(Math.max(-22, Math.min(22, -e.deltaY * unit)) * 0.01), e.clientX, e.clientY);
    else if (zv.vb.w < zv.fit.w) zPan(-e.deltaX * unit, -e.deltaY * unit);
  }, { passive: false });
  // Drag pans after 4 px of movement and then eats its click; two pointers pinch.
  const zPtrs = new Map(); let zDrag = null, zPinch = null, zDragged = false, lbDown = null;
  lightbox.addEventListener('pointerdown', (e) => {
    lbDown = e.target === lightbox; zDragged = false;
    if (!zv || !e.target.closest('.lb-stage') || (e.pointerType === 'mouse' && e.button !== 0)) return;
    zPtrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (zPtrs.size === 1) zDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false };
    else if (zPtrs.size === 2) { const [a, b] = [...zPtrs.values()]; zPinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, z: zv.fit.w / zv.vb.w }; zDrag = null; zDragged = true; }
  });
  lightbox.addEventListener('pointermove', (e) => {
    if (!zv || !zPtrs.has(e.pointerId)) return;
    const last = zPtrs.get(e.pointerId); zPtrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (zPinch && zPtrs.size === 2) { const [a, b] = [...zPtrs.values()]; zAt(zPinch.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / zPinch.d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); return; }
    if (!zDrag || zDrag.id !== e.pointerId) return;
    if (!zDrag.on) { if (Math.hypot(e.clientX - zDrag.x, e.clientY - zDrag.y) < 4) return; zDrag.on = true; zDragged = true; zv.stage.setPointerCapture(e.pointerId); zv.stage.classList.toggle('grabbing', zv.vb.w < zv.fit.w); zPan(e.clientX - zDrag.x, e.clientY - zDrag.y); return; }
    zPan(e.clientX - last[0], e.clientY - last[1]);
  });
  function zUp(e) { if (!zPtrs.delete(e.pointerId)) return; if (zPtrs.size < 2) zPinch = null; if (!zPtrs.size) { zDrag = null; if (zv) zv.stage.classList.remove('grabbing'); setTimeout(() => { zDragged = false; }); } }
  lightbox.addEventListener('pointerup', zUp); lightbox.addEventListener('pointercancel', zUp);
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-copy]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const pre = document.getElementById(b.dataset.copy); if (!pre) return;
    // A listing's line numbers are not part of its text.
    const text = pre.cloneNode(true); text.querySelectorAll('.ln, .ex-ln').forEach((n) => n.remove());
    try { await navigator.clipboard.writeText(text.textContent); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 900); } catch {}
  }, true);
`
