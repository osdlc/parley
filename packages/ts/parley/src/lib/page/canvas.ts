/**
 * The canvas: a document's blocks as cards on a plane the reader pans and zooms, laid out in
 * reading order. A document asks for it with `layout: "canvas"`; Layout, in the corner fold-out and
 * in Settings, lets a reader pick Linear or Canvas for one document in this browser. A phone and
 * print always read the blocks as one column.
 *
 * The reading pane (`#left`) stays the one scrolling box. On a canvas it scrolls both ways, and its
 * `.left-inner` is scaled, so everything that finds a place by scrolling (the item keys, Show in
 * page, the line, the pins, the keyboard focus) still finds it. The plane owns the bottom edge: a
 * line across it with the cards, the marks and the span in view, and the zoom control. The panels
 * are margins: an open panel insets the plane by `--room-l` or `--room-r` in every mode, so no
 * card is ever under one.
 */
import { ctl } from './icons.ts'

/** A card's width (a wide card spans two and the gap), the gap, the plane's margin, the most zoom. */
const CV_U = 440,
  CV_G = 56,
  CV_P = 72,
  CV_MAX = 2
/** The narrowest and the shortest the plane is taken to be: two open panels that leave less keep one. */
const CV_FLOOR = 200
/** What the chrome takes over the plane, top and bottom, in Islands and in Bars. */
const CV_ROOM = { islands: [62, 52], bars: [12, 12] }

/** The note a phone shows on a canvas document, among the banners. */
export const CANVAS_NOTE_HTML = `<div class="banner" id="cv-note" role="status" hidden>This page is a canvas on a wider screen. Here it reads as one column.</div>`

/** The bottom edge of a canvas: the line across the plane, and the zoom control. */
export const CANVAS_HTML = /* @__PURE__ */ (() =>
  `<div class="cv-foot" id="cv-foot" hidden><div class="cv-line" id="cv-line" role="group" aria-label="The canvas from left to right"><span class="cv-rule"></span><div class="cv-cards"></div><div class="cv-marks"></div><span class="cv-view" title="Drag to pan"></span></div><div class="cv-zoom" id="cv-zoom" role="toolbar" aria-label="Zoom">${[
    ['-', 'Zoom out (-)', ctl('minus', 'Zoom out')],
    ['', '', '<span class="cv-z" title="Zoom level">100%</span>'],
    ['+', 'Zoom in (+)', ctl('plus', 'Zoom in')],
    ['0', 'Fit every card (0)', ctl('fit', 'Fit')],
  ]
    .map(([k, t, g]) =>
      k ? `<button type="button" class="bar-btn" data-cv="${k}" title="${t}">${g}</button>` : g,
    )
    .join('')}</div></div>`)()

/** The plane, its cards and its bottom edge, on a screen wider than a phone. */
export const CANVAS_CSS = /* @__PURE__ */ (() => `\
.cv-foot { display: none; }
/* The canvas's keys are listed only on a canvas. */
body:not(.canvas) .keylist .cv-only { display: none; }
@media screen and (min-width: 761px) {
  /* What the panels take from the plane's sides: an open card its room, in every mode, so no card is ever under one. A column already takes its own. */
  body.canvas { --room-l: 0px; --room-r: 0px; --cv-foot: ${CV_ROOM.islands[1]}px; }
  body.canvas.nav-float.nav-open { --room-l: calc(var(--nav-card) + 32px); }
  body.canvas.right-float.right-open { --room-r: var(--conv-room); }
  /* The banners over the plane end where an open card starts, as a pinned card's do. */
  body.canvas.nav-float.nav-open .banners { padding-left: calc(var(--nav-card) + 32px); }
  body.canvas.right-float.right-open .banners { padding-right: calc(var(--conv-room) - 36px); }
  :root[data-style="bars"] body.canvas { --cv-foot: 38px; }
  body.canvas .left { margin: 0 var(--room-r) 0 var(--room-l); padding: 0 !important; overscroll-behavior: contain; touch-action: pan-x pan-y; transition: none; background-image: radial-gradient(var(--line-strong) 1px, transparent 1.5px); background-size: max(12px, calc(24px * var(--z, 1))) max(12px, calc(24px * var(--z, 1))); background-position: var(--cv-x, 0) var(--cv-y, 0); background-attachment: local; }
  body.canvas .center::before { display: none; }
  /* The plane has no size of its own: its cards and its far corner (::after) give the scroll its extent. */
  body.canvas .left-inner { width: 0; height: 0; max-width: none; margin: var(--cv-y, 0) 0 0 var(--cv-x, 0); transform: scale(var(--z, 1)); transform-origin: 0 0; }
  body.canvas .left-inner::after { content: ''; position: absolute; left: var(--cv-ex, 0); top: var(--cv-ey, 0); width: 1px; height: 1px; }
  body.canvas .left-inner > :not(.pins) { position: absolute; width: ${CV_U}px; margin: 0; padding: 22px 26px; border: 0; border-radius: 10px; background: var(--pane); box-shadow: 0 0 0 1px var(--line), 0 4px 18px rgba(0,0,0,.05); container-type: inline-size; }
  body.canvas .left-inner > .cv-wide { width: ${2 * CV_U + CV_G}px; }
  /* A wide diagram fits its card, as before: the plane zooms, and a box that scrolls sideways would take the pan. */
  body.canvas .diagram { min-width: 0; }
  /* A heading and the block after it read as one card, the seam between them hidden. */
  body.canvas .left-inner > .cv-lead { padding-bottom: 2px; border-radius: 10px 10px 0 0; clip-path: inset(-40px -40px 0 -40px); }
  body.canvas .left-inner > .cv-led { padding-top: 6px; border-radius: 0 0 10px 10px; clip-path: inset(0 -9999px -9999px -9999px); }
  /* An open callout may reach past its card; it shows over the cards under it. */
  body.canvas .left-inner > :has(.node-pop) { z-index: 3; }
  body.canvas.cv-pan .left, body.canvas.cv-pan .left * { cursor: grab !important; }
  body.canvas.cv-grabbing .left, body.canvas.cv-grabbing .left * { cursor: grabbing !important; user-select: none; }
  /* The other edges stop above the plane's. */
  body.canvas .line { bottom: var(--cv-foot); }
  body.canvas.nav-aside .nav-pane { bottom: var(--cv-foot); }
  /* A floating conversation is as tall as what it holds, up to the plane's bottom edge. */
  body.canvas.right-float .conv { bottom: auto; max-height: calc(100vh - 62px - var(--cv-foot)); }
  body.canvas .line-view { cursor: grab; }
  /* Islands: the line along the bottom and the zoom control in a glass island at its right end. */
  body.canvas .cv-foot { position: absolute; z-index: 6; left: calc(var(--room-l) + 12px); right: calc(var(--room-r) + 8px); bottom: 8px; display: flex; align-items: center; gap: 10px; height: 32px; pointer-events: none; }
  body.canvas .cv-foot > * { pointer-events: auto; }
  /* The cards fade out under the line, as the reading does under the islands. */
  body.canvas .cv-foot::before { content: ''; position: absolute; z-index: -1; inset: -10px -8px -8px -12px; background: linear-gradient(transparent, var(--bg) 55%); pointer-events: none; }
  .cv-line { position: relative; flex: 1; min-width: 0; height: 100%; cursor: pointer; touch-action: none; }
  .cv-rule { position: absolute; left: 0; right: 0; top: 50%; height: 1px; background: var(--line-strong); }
  .cv-cards, .cv-marks { position: absolute; inset: 0; pointer-events: none; }
  /* A mark stays pressable over the span in view. */
  .cv-marks { z-index: 1; }
  .cv-cards i { position: absolute; top: 12px; height: 8px; border-radius: 2px; background: var(--line-strong); }
  .cv-view { position: absolute; top: 5px; bottom: 5px; border-radius: 4px; background: var(--fg); opacity: .16; cursor: grab; }
  .cv-view:hover { opacity: .26; }
  .cv-view.held { opacity: .34; cursor: grabbing; }
  .cv-marks .cv-mark { right: auto; top: 50%; width: 14px; height: 20px; margin: -10px 0 0 -7px; pointer-events: auto; }
  .cv-mark.t i { width: 2px; height: 11px; }
  .cv-mark.t.new i { width: 3px; height: 11px; }
  .cv-zoom { flex: none; display: flex; align-items: center; gap: 1px; height: 32px; padding: 0 3px; border-radius: 16px; background: var(--glass); -webkit-backdrop-filter: blur(18px) saturate(1.4); backdrop-filter: blur(18px) saturate(1.4); box-shadow: 0 0 0 1px var(--line); }
  .cv-zoom .bar-btn { height: 26px; min-width: 26px; }
  .cv-z { min-width: 42px; text-align: center; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
  /* Bars: a bottom bar across the reading's room, the zoom control at its right end. */
  :root[data-style="bars"] body.canvas .cv-foot::before { display: none; }
  :root[data-style="bars"] body.canvas .cv-foot { position: relative; inset: auto; flex: none; height: 30px; margin: 0 var(--room-r) 0 var(--room-l); padding: 0 6px 0 12px; border-top: 1px solid var(--line); background: var(--pane); }
  :root[data-style="bars"] .cv-zoom { height: 28px; background: none; box-shadow: none; -webkit-backdrop-filter: none; backdrop-filter: none; }
}

`)()

/**
 * The layout choice, the plane's layout, pan and zoom, the bottom line, and Show in page on a
 * canvas. The rest of the page asks `cvOn` whether the canvas is on; the marks and the pins take
 * their places from `cvZ` and `cvAt`; Show in page, the item keys and the callout bring a place into
 * view with `cvShow` and `cvSeen`; a rewrite and a reload keep the reader's place with `cvKeep`,
 * `cvBack` and `cvRestore`. The zoom steps (`zoomKey`, `wheelZoom`) are the expanded figure's.
 */
export const CANVAS_JS = /* @__PURE__ */ (() => `\
  // ---- the canvas: the blocks as cards on a plane, in reading order. Cards fill columns of one width:
  // prose, headings and the head take one, a figure, a drawing, a table or a listing two. Each
  // card goes to the highest place that holds it, the leftmost of equals, so the plane reads left
  // to right and top to bottom. The columns are chosen again until the reader pans or zooms; after
  // that each card keeps its column, so a card that grows or narrows only moves the cards under it,
  // and a rewrite puts each card back in its column with the card the reader was looking at in place.
  const cvFoot = $('#cv-foot'), cvLine = $('#cv-line'), cvView = $('.cv-view', cvLine), cvZOut = $('.cv-z', cvFoot);
  const CV_U = ${CV_U}, CV_G = ${CV_G}, CV_P = ${CV_P}, CV_MAX = ${CV_MAX};
  let cvZ = 1, cvW = 0, cvH = 0, cvCols = 2, cvLive = false, cvTouched = false, cvWant = null, cvT = 0, cvAnim = 0, cvGoal = 0, cvPlaced = null, layoutPick = null;
  function cvOn() { return body.classList.contains('canvas'); }
  const cvInner = () => $('.left-inner', left);
  const cvCards = () => $$(':scope > :not(.pins)', cvInner());
  // The room the chrome takes over the plane, top and bottom: the islands, the line along the bottom.
  const cvTop = () => (root.dataset.style === 'bars' ? ${CV_ROOM.bars[0]} : ${CV_ROOM.islands[0]}), cvBottom = () => (root.dataset.style === 'bars' ? ${CV_ROOM.bars[1]} : ${CV_ROOM.islands[1]});
  // The reader's pick for this document (held here too, for a browser that keeps nothing), else the document's own layout.
  const layoutKey = () => 'parley:layout:' + DATA.doc;
  function layoutChoice() { let v = layoutPick; if (!v) try { v = localStorage.getItem(layoutKey()); } catch {} return v === 'linear' || v === 'canvas' ? v : DATA.layout === 'canvas' ? 'canvas' : 'linear'; }
  /** Lay the page out as the choice says: a canvas, or one column on a phone and for a linear choice. */
  function cvApply() {
    const want = layoutChoice() === 'canvas', on = want && !phoneMq.matches, was = cvLive;
    prefShow('layout', want ? 'canvas' : 'linear');
    $('#cv-note').hidden = !(want && phoneMq.matches);
    body.classList.toggle('canvas', on); cvFoot.hidden = !on; cvLive = on;
    // Coming on (from a phone's width, say) starts at Fit, with the columns chosen for the new width.
    cvRo.disconnect(); cvRo.observe(left);
    if (on) {
      if (!was) { cvTouched = false; cvZ = 1; }
      // A card's height must be known to place it, so its pictures load now, not when scrolled to.
      $$('img[loading="lazy"]', left).forEach((i) => { i.loading = 'eager'; });
      cvCards().forEach((c) => cvRo.observe(c));
      cvLayout(!was); if (!was) cvFitNow();
    } else if (was) {
      cancelAnimationFrame(cvAnim); cancelAnimationFrame(cvT); cvGoal = 0; cvWant = null;
      cvCards().forEach((c) => { c.style.left = c.style.top = ''; c.classList.remove('cv-wide', 'cv-lead', 'cv-led'); delete c.dataset.cv; });
      ['--z', '--cv-x', '--cv-y', '--cv-ex', '--cv-ey'].forEach((p) => left.style.removeProperty(p));
      left.scrollLeft = 0;
    }
    if (on !== was) { marksSoon(); const at = placeEl(selected); if (at) at.scrollIntoView({ block: 'center', inline: 'center' }); }
  }
  /** How many columns a card spans. A picture taller than wide takes one; a heading as many as the card it heads. */
  function cvSpan(c) {
    const next = c.nextElementSibling;
    if (c.matches('.heading-block')) return next && !next.matches('.heading-block, .pins') ? cvSpan(next) : 1;
    if (c.matches('.doc-head')) return 1;
    if ($('svg:not(.ic), table, pre, iframe, video, .diff', c)) return 2;
    const img = $('img', c);
    return img && !(img.naturalHeight > img.naturalWidth * 1.1) ? 2 : 1;
  }
  const cvWide = (c) => (c.classList.contains('cv-wide') ? 2 : 1);
  /** A heading and the block after it make one card: the heading's part has no gap under it. */
  const cvLeads = (c, next) => c.matches('.heading-block') && !!next && !next.matches('.heading-block');
  const cvGap = (c) => (c.classList.contains('cv-lead') ? 0 : CV_G);
  /**
   * Place the cards. fresh: choose the columns again. Else each card keeps its column, held inside the
   * plane when it widens; a card new to the plane takes the column of the card before it. Until the
   * reader moves the plane, a card that is new or changes its width lays the plane out afresh.
   */
  function cvLayout(fresh) {
    if (!cvOn() || !cvInner()) return;
    const cards = cvCards();
    if (!cards.some((c) => c.dataset.cv) || (!cvTouched && cards.some((c) => !c.dataset.cv || cvWide(c) !== cvSpan(c)))) fresh = true;
    cards.forEach((c, i) => { c.classList.toggle('cv-wide', cvSpan(c) === 2); const lead = cvLeads(c, cards[i + 1]); c.classList.toggle('cv-lead', lead); if (cards[i + 1]) cards[i + 1].classList.toggle('cv-led', lead); });
    if (cards[0]) cards[0].classList.remove('cv-led');
    if (!fresh) { let k = 0; for (const c of cards) { k = Math.max(0, Math.min(c.dataset.cv ? Number(c.dataset.cv) : k, cvCols - cvWide(c))); c.dataset.cv = String(k); } }
    else {
      const hs = cards.map((c) => c.offsetHeight), area = cards.reduce((n, c, i) => n + (hs[i] + cvGap(c)) * cvWide(c), 0);
      // As many columns as make the plane about the shape of the screen.
      const room = Math.max(${CV_FLOOR}, left.clientHeight - cvTop() - cvBottom());
      cvCols = Math.max(2, Math.min(12, Math.round(Math.sqrt((left.clientWidth / room) * area / (CV_U + CV_G)))));
      // The block after a heading goes right under it, on the same card.
      const tops = Array(cvCols).fill(0); let held = -1;
      cards.forEach((c, i) => {
        const s = cvWide(c); if (held + s > cvCols) held = -1;
        let at = held, low = held < 0 ? Infinity : Math.max(...tops.slice(at, at + s));
        if (held < 0) for (let k = 0; k + s <= cvCols; k++) { const y = Math.max(...tops.slice(k, k + s)); if (y < low - 1) { low = y; at = k; } }
        held = c.matches('.heading-block') ? at : -1;
        c.dataset.cv = String(at);
        for (let k = at; k < at + s; k++) tops[k] = low + hs[i] + cvGap(c);
      });
    }
    const tops = Array(cvCols).fill(CV_P);
    for (const c of cards) {
      const k = Number(c.dataset.cv), s = cvWide(c), y = Math.max(...tops.slice(k, k + s));
      c.style.left = CV_P + k * (CV_U + CV_G) + 'px'; c.style.top = y + 'px';
      for (let j = k; j < k + s; j++) tops[j] = y + c.offsetHeight + cvGap(c);
    }
    cvW = 2 * CV_P + cvCols * CV_U + (cvCols - 1) * CV_G; cvH = Math.max(...tops) - CV_G + CV_P;
    cvSize();
  }
  const cvMin = () => Math.max(0.02, Math.min(0.1, cvFitZoom()));
  /** Apply the zoom: the plane is centred while it is smaller than the view, and clears the chrome above and below. */
  function cvSize() {
    if (!cvOn()) return;
    const s = left.style, top = cvTop(), room = left.clientHeight - top - cvBottom();
    s.setProperty('--z', String(cvZ));
    s.setProperty('--cv-x', Math.max(0, (left.clientWidth - cvW * cvZ) / 2) + 'px');
    s.setProperty('--cv-y', top + Math.max(0, (room - cvH * cvZ) / 2) + 'px');
    s.setProperty('--cv-ex', cvW - 1 + 'px'); s.setProperty('--cv-ey', cvH - 1 + cvBottom() / cvZ + 'px');
    cvZOut.textContent = Math.round(cvZ * 100) + '%';
    cvDraw();
  }
  /** The zoom that frames every card. */
  function cvFitZoom() { return Math.min(1, (Math.max(${CV_FLOOR}, left.clientWidth) - 24) / (cvW || 1), Math.max(${CV_FLOOR}, left.clientHeight - cvTop() - cvBottom()) / (cvH || 1)); }
  function cvFitNow() { cvZ = cvFitZoom(); cvSize(); left.scrollLeft = 0; left.scrollTop = 0; }
  /** Both panels are open and leave the plane too narrow to read: one of them closes, as on a phone. */
  function cvCrowded() { return cvOn() && isOpen('nav') && isOpen('right') && left.clientWidth < ${CV_FLOOR}; }
  /** The view on screen, clear of the chrome. An open panel is a margin, so it is never over the view. */
  function cvBounds() {
    const v = left.getBoundingClientRect();
    return { l: v.left, r: v.left + left.clientWidth, t: v.top + cvTop(), b: v.top + left.clientHeight - cvBottom() };
  }
  /** The middle of the view, on screen. */
  function cvMid() { const v = cvBounds(); return [(v.l + v.r) / 2, (v.t + v.b) / 2]; }
  /** The point on the plane under a point on screen. */
  function cvAt(px, py) { const b = cvInner().getBoundingClientRect(); return [(px - b.left) / cvZ, (py - b.top) / cvZ]; }
  /** Zoom to z with the plane's point (x, y) at the screen's (px, py). */
  function cvPut(z, x, y, px, py) {
    cvZ = Math.max(cvMin(), Math.min(CV_MAX, z)); cvSize();
    const b = cvInner().getBoundingClientRect();
    left.scrollLeft += b.left + x * cvZ - px; left.scrollTop += b.top + y * cvZ - py;
    marksSoon();
  }
  /** The reader moved the plane: the columns stay as they are, and a restored view is theirs now. */
  function cvUser() { cvTouched = true; cvWant = null; cancelAnimationFrame(cvAnim); cvGoal = 0; }
  function cvZoomAt(z, px, py) { cvUser(); const [x, y] = cvAt(px, py); cvPut(z, x, y, px, py); }
  /** Glide to zoom z with the plane's point (x, y) mid-view. */
  function cvGo(z, x, y) {
    cvUser();
    const [px, py] = cvMid(), [x0, y0] = cvAt(px, py), z0 = cvZ, t0 = performance.now(), ms = glide() === 'smooth' ? 320 : 0;
    z = cvGoal = Math.max(cvMin(), Math.min(CV_MAX, z));
    const step = (t) => {
      const k = ms ? Math.min(1, (t - t0) / ms) : 1, e = 1 - Math.pow(1 - k, 3);
      cvPut(z0 * Math.pow(z / z0, e), x0 + (x - x0) * e, y0 + (y - y0) * e, px, py);
      if (k < 1) cvAnim = requestAnimationFrame(step); else cvGoal = 0;
    };
    step(t0);
  }
  /** The box on screen that holds every element given. */
  function cvBox(els) {
    const rs = els.filter(Boolean).map((e) => e.getBoundingClientRect()), l = Math.min(...rs.map((r) => r.left)), t = Math.min(...rs.map((r) => r.top));
    return { left: l, top: t, width: Math.max(...rs.map((r) => r.right)) - l, height: Math.max(...rs.map((r) => r.bottom)) - t };
  }
  /** Whether the elements show whole in the view, at a size to read. */
  function cvSeen(...els) {
    const r = cvBox(els), v = cvBounds();
    return cvZ >= 0.6 && r.left >= v.l && r.left + r.width <= v.r && r.top >= v.t && r.top + r.height <= v.b;
  }
  /** Show in page on a canvas: the place (with a callout, say) mid-view at a size to read, its top in view when it is taller than the view. */
  function cvShow(...els) {
    const r = cvBox(els), v = cvBounds(), room = v.b - v.t;
    const [x, y] = cvAt(r.left, r.top), w = r.width / cvZ, h = r.height / cvZ;
    const fit = Math.min((v.r - v.l - 64) / (w || 1), (room - 48) / (h || 1));
    const z = cvZ < 0.85 ? Math.max(0.85, Math.min(1, fit)) : Math.min(cvZ, Math.max(0.85, fit));
    cvGo(z, x + w / 2, h * z > room - 48 ? y + (room / 2 - 24) / z : y + h / 2);
  }
  /** The zoom keys and the zoom control: in, out, and Fit. */
  function cvKey(k) {
    const [px, py] = cvMid(), [x, y] = cvAt(px, py);
    // A key pressed while the plane still glides counts from where the glide goes.
    const [f] = zoomKey(k); if (!f) cvGo(cvFitZoom(), cvW / 2, cvH / 2); else cvGo((cvGoal || cvZ) * f, x, y);
  }
  $('#cv-zoom').addEventListener('click', (e) => { const b = e.target.closest('[data-cv]'); if (b) cvKey(b.dataset.cv); });
  document.addEventListener('keydown', (e) => {
    const k = zoomKey(e.key);
    if (!k || (k.length && !k[0]) || !cvOn() || e.metaKey || e.ctrlKey || e.altKey || isTyping(e) || overlayOpen()) return;
    e.preventDefault(); cvKey(e.key);
  });
  // ---- pan: a plain wheel or a trackpad scrolls the plane; Ctrl or Cmd with the wheel zooms at the
  // pointer, as a pinch does. A mouse drags the empty plane, or anything while Space is held.
  left.addEventListener('wheel', (e) => {
    if (!cvOn()) return;
    if (!e.ctrlKey && !e.metaKey) { cvUser(); return; }
    e.preventDefault(); cvZoomAt(cvZ * wheelZoom(e), e.clientX, e.clientY);
  }, { passive: false });
  // Safari's trackpad pinch, and two fingers on a touch screen.
  let cvG = 1, cvPinch = null;
  left.addEventListener('gesturestart', (e) => { if (cvOn()) { e.preventDefault(); cvG = cvZ; } });
  left.addEventListener('gesturechange', (e) => { if (cvOn()) { e.preventDefault(); cvZoomAt(cvG * e.scale, e.clientX, e.clientY); } });
  const cvTwo = (t) => [Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1, (t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2];
  left.addEventListener('touchstart', (e) => { if (cvOn() && e.touches.length === 2) { const [d, x, y] = cvTwo(e.touches); cvPinch = { d, z: cvZ, at: cvAt(x, y) }; } }, { passive: true });
  left.addEventListener('touchmove', (e) => { if (!cvOn()) return; cvUser(); if (!cvPinch || e.touches.length !== 2) return; e.preventDefault(); const [d, x, y] = cvTwo(e.touches); cvPut(cvPinch.z * d / cvPinch.d, cvPinch.at[0], cvPinch.at[1], x, y); }, { passive: false });
  left.addEventListener('touchend', (e) => { if (e.touches.length < 2) cvPinch = null; });
  let cvSpace = false, cvDragged = false;
  left.addEventListener('pointerdown', (e) => {
    // A press on a card selects it or its words; only a press on the empty plane, or with Space held, pans.
    if (!cvOn() || e.button !== 0 || e.pointerType === 'touch' || (!cvSpace && e.target !== left && e.target !== cvInner())) return;
    cvUser(); e.preventDefault(); try { left.setPointerCapture(e.pointerId); } catch {} body.classList.add('cv-grabbing');
    const x0 = e.clientX, y0 = e.clientY, sl = left.scrollLeft, st = left.scrollTop; cvDragged = false;
    const move = (m) => { if (Math.hypot(m.clientX - x0, m.clientY - y0) > 4) cvDragged = true; left.scrollLeft = sl - (m.clientX - x0); left.scrollTop = st - (m.clientY - y0); };
    const ends = ['pointerup', 'pointercancel', 'lostpointercapture'];
    // The click that ends a drag comes before the timer, which clears the drag for the next press.
    const up = () => { left.removeEventListener('pointermove', move); ends.forEach((t) => left.removeEventListener(t, up)); body.classList.remove('cv-grabbing'); setTimeout(() => { cvDragged = false; }); };
    left.addEventListener('pointermove', move); ends.forEach((t) => left.addEventListener(t, up));
  });
  // A drag that panned is no click on what it ended over.
  left.addEventListener('click', (e) => { if (cvDragged) { e.stopPropagation(); e.preventDefault(); } }, true);
  // Space pans, unless the focus is on something Space presses: a control, an item, a field.
  const cvSpaceOff = () => { cvSpace = false; body.classList.remove('cv-pan'); };
  addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || !cvOn() || e.metaKey || e.ctrlKey || e.altKey || overlayOpen() || e.target.closest('input, textarea, select, button, a[href], summary, [tabindex], [contenteditable]')) return;
    e.preventDefault(); if (!cvSpace) { cvSpace = true; body.classList.add('cv-pan'); }
  });
  addEventListener('keyup', (e) => { if (e.code === 'Space') cvSpaceOff(); });
  addEventListener('blur', cvSpaceOff);
  // ---- the line along the bottom: the cards and the marks from left to right, and the span in view.
  // Drag the span to pan; press elsewhere to go there, or on a mark to open it.
  function cvDraw() {
    if (!cvOn()) return;
    const w = cvLine.clientWidth, sw = left.scrollWidth || 1, x0 = Math.max(0, (left.clientWidth - cvW * cvZ) / 2), at = (x) => ((x0 + x * cvZ) / sw) * w;
    $('.cv-cards', cvLine).replaceChildren(...cvCards().map((c) => { const i = document.createElement('i'); i.style.left = at(parseFloat(c.style.left) || 0) + 'px'; i.style.width = Math.max(2, (c.offsetWidth * cvZ / sw) * w) + 'px'; return i; }));
    $('.cv-marks', cvLine).replaceChildren(...marks.flatMap((m, i) => {
      if (m.px == null) return [];
      const b = document.createElement('button'); b.type = 'button'; b.tabIndex = -1; b.className = 'line-mark cv-mark ' + m.kind + ' ' + m.state + m.more;
      b.dataset.i = String(i); b.style.left = at(m.px) + 'px'; b.title = markName(m); b.appendChild(document.createElement('i'));
      return [b];
    }));
    cvViewDraw();
  }
  function cvViewDraw() { const w = cvLine.clientWidth, sw = left.scrollWidth || 1; cvView.style.left = (left.scrollLeft / sw) * w + 'px'; cvView.style.width = Math.max(14, (left.clientWidth / sw) * w) + 'px'; }
  left.addEventListener('scroll', () => { if (cvOn()) cvViewDraw(); }, { passive: true });
  let cvPress = null;
  cvLine.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault(); cvUser(); try { cvLine.setPointerCapture(e.pointerId); } catch {}
    cvPress = { x: e.clientX, sl: left.scrollLeft, grab: e.target === cvView, moved: false, mark: e.target.closest('.cv-mark') };
    cvView.classList.toggle('held', cvPress.grab);
  });
  cvLine.addEventListener('pointermove', (e) => {
    const p = cvPress; if (!p) return;
    if (Math.abs(e.clientX - p.x) > 4) p.moved = true; if (!p.moved) return;
    const sw = left.scrollWidth, r = cvLine.getBoundingClientRect();
    left.scrollLeft = p.grab ? p.sl + ((e.clientX - p.x) / r.width) * sw : ((e.clientX - r.left) / r.width) * sw - left.clientWidth / 2;
  });
  cvLine.addEventListener('pointerup', (e) => {
    const p = cvPress; cvPress = null; cvView.classList.remove('held'); if (!p || p.moved) return;
    if (p.mark) { openMark(marks[p.mark.dataset.i]); return; }
    const r = cvLine.getBoundingClientRect();
    if (!p.grab) left.scrollTo({ left: ((e.clientX - r.left) / r.width) * left.scrollWidth - left.clientWidth / 2, behavior: glide() });
  });
  cvLine.addEventListener('pointercancel', () => { cvPress = null; cvView.classList.remove('held'); });
  // ---- keep it laid out: a card that grows (a picture loads, a fold opens), the view that changes size.
  // Until the reader moves the plane it is laid out afresh and framed whole.
  function cvSoon() {
    if (!cvOn()) return;
    cancelAnimationFrame(cvT);
    cvT = requestAnimationFrame(() => {
      // A narrower window with both panels open closes the contents: below 1100 px, where two can crowd, they close by themselves.
      if (cvCrowded()) openPane('nav', false);
      // A saved place holds while the cards settle, and is the reader's no more once they scroll away from it.
      if (cvWant && cvPlaced && (Math.abs(left.scrollLeft - cvPlaced[0]) > 1 || Math.abs(left.scrollTop - cvPlaced[1]) > 1)) cvWant = null;
      cvLayout(!cvTouched);
      if (cvWant) cvPlace(cvWant); else if (!cvTouched) cvFitNow();
      marksSoon();
    });
  }
  const cvRo = new ResizeObserver(cvSoon);
  cvRo.observe(left);
  phoneMq.addEventListener('change', cvApply);
  prefKeys('layout', (v) => { layoutPick = v; try { localStorage.setItem(layoutKey(), v); } catch {} cvApply(); });
  addEventListener('storage', (e) => { if (e.key === layoutKey()) { layoutPick = null; cvApply(); } });
  /**
   * The reader's place, once they have moved the plane: the zoom, each card's column, and the card
   * nearest the middle of the view with where it is in the reading pane (a banner may move the pane).
   * A view still at Fit is framed again.
   */
  function cvKeep() {
    if (!cvOn() || !cvTouched) return null;
    const [mx, my] = cvMid(), v = left.getBoundingClientRect(), cards = {}; let near = null, best = Infinity;
    for (const c of cvCards()) {
      if (!c.id) continue; cards[c.id] = Number(c.dataset.cv);
      const b = c.getBoundingClientRect(), d = Math.hypot(Math.max(b.left - mx, 0, mx - b.right), Math.max(b.top - my, 0, my - b.bottom));
      if (d < best) { best = d; near = [c.id, b.left - v.left, b.top - v.top]; }
    }
    return { z: cvZ, x: left.scrollLeft, y: left.scrollTop, cols: cvCols, cards, near };
  }
  /** Give the cards of a place their columns again: the same card, by id, in the same column. */
  function cvCarry(at) { cvCols = at.cols || cvCols; for (const c of cvCards()) { const k = c.id && at.cards ? at.cards[c.id] : null; if (k != null) c.dataset.cv = String(k); else delete c.dataset.cv; } }
  /** Zoom as the place was, and pan so its card is where it was in the reading pane. */
  function cvPlace(at) {
    cvZ = Math.max(cvMin(), Math.min(CV_MAX, at.z)); cvSize();
    const c = at.near && document.getElementById(at.near[0]), v = left.getBoundingClientRect();
    if (c && left.contains(c)) { const b = c.getBoundingClientRect(); left.scrollLeft += b.left - v.left - at.near[1]; left.scrollTop += b.top - v.top - at.near[2]; }
    else { left.scrollLeft = at.x; left.scrollTop = at.y; }
    cvPlaced = [left.scrollLeft, left.scrollTop];
  }
  /** After a rewrite is swapped in: the cards keep their columns and the reader's card stays put. */
  function cvBack(at) {
    if (at && cvOn()) cvCarry(at);
    cvApply();
    if (at && cvOn()) { cvLayout(false); cvWant = at; cvPlace(at); }
  }
  /** A place saved over a reload, put back once the cards are placed. */
  function cvRestore(at) { if (cvOn() && at && typeof at === 'object' && !Array.isArray(at)) { cvTouched = true; cvCarry(at); cvLayout(false); cvWant = at; cvPlace(at); } }
  cvApply();

`)()
