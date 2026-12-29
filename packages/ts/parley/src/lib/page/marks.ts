/**
 * Marks: every question and thread with a place in the reading, shown twice. The line down the
 * right edge is the whole reading end to end, with a mark for each one and the span now in view.
 * The pins sit in the margin beside the place itself, tied to a faint outline on it.
 *
 * Both are drawn from one list (`readMarks`) and one measure of where a mark is on screen
 * (`markRects`), and both open a mark through `openMark`. On a canvas (`canvas.ts`) the reading
 * still scrolls, both ways: the line is the plane from top to bottom, a pin sits in its card's
 * margin, and Show in page pans and zooms instead of scrolling.
 */

/** The line and the label a mark shows under the pointer or the finger. */
export const LINE_HTML = `<div class="line" id="line" role="group" aria-label="Questions and threads along the page"><span class="line-rule"></span><span class="line-view"></span><div class="line-marks"></div></div>
<div class="line-tip" id="line-tip" role="tooltip" hidden></div>`

/** The line, its marks, and the pins in the margin. */
export const MARKS_CSS = `\
/* The line: the reading end to end down the right edge. It stands in for the scroll bar. */
.line { position: fixed; z-index: 8; top: 14px; bottom: 14px; right: 0; width: var(--line-w); cursor: pointer; touch-action: none; }
:root[data-style="bars"] .line { top: calc(var(--bar) + 8px); }
.line-rule { position: absolute; top: 0; bottom: 0; right: 13px; width: 1px; background: var(--line-strong); }
.line-view { position: absolute; right: 12px; width: 3px; border-radius: 2px; background: var(--fg); opacity: .55; }
/* A finger held still on the line: its drag now scrubs. */
.line.held .line-view { opacity: 1; box-shadow: 0 0 0 3px color-mix(in srgb, var(--fg) 18%, transparent); }
/* A question is a ring, filled once answered; a thread is a dash, thicker with a new reply. */
.line-mark { position: absolute; right: 4px; display: grid; place-items: center; width: 20px; height: 7px; margin-top: -3.5px; padding: 0; border: 0; background: none; cursor: pointer; }
.line-mark i { display: block; transition: transform .12s; }
.line-mark:hover i { transform: scale(1.5); }
.line-mark.q i { width: 7px; height: 7px; border: 1.5px solid var(--danger); border-radius: 50%; background: var(--pane); }
.line-mark.q.asked i { border-color: var(--warn); background: var(--warn); }
.line-mark.q.answered i { width: 5px; height: 5px; border-color: var(--ok); background: var(--ok); }
.line-mark.q.blocking:where(:not(.answered)) i { width: 9px; height: 9px; background: var(--danger); }
.line-mark.t i { width: 11px; height: 2px; border-radius: 1px; background: var(--muted); }
.line-mark.t.new i { height: 3px; background: var(--accent); }
.line-mark.q.new i { border-color: var(--accent); background: var(--accent); }
.line-tip { position: fixed; z-index: 15; max-width: min(280px, calc(100vw - 60px)); padding: 6px 10px; border-radius: 10px; background: var(--pane); box-shadow: var(--shadow), 0 0 0 1px var(--line); font-size: 12px; line-height: 1.4; pointer-events: none; }
/* Pins: one beside each place a question or a thread is about, with a hairline to a faint outline
   on the place. They scroll with the reading. Their words are attributes, so no search of the
   reading's text finds them. */
.left-inner { position: relative; }
.pins { position: absolute; z-index: 3; inset: 0 0 auto; height: 0; pointer-events: none; user-select: none; -webkit-user-select: none; }
.pins svg { position: absolute; left: 0; top: 0; width: 1px; height: 1px; overflow: visible; }
.pins path { fill: none; stroke: var(--accent); stroke-width: 1; opacity: .22; transition: opacity .12s; }
.pins path.q { stroke: var(--danger-text); }
.pins path.hot { opacity: .8; }
.pin-box { position: absolute; border-radius: 6px; box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 16%, transparent); transition: box-shadow .12s, background .12s; }
.pin-box.q { box-shadow: 0 0 0 1px color-mix(in srgb, var(--danger-text) 16%, transparent); }
.pin-box.hot { background: color-mix(in srgb, var(--accent) 7%, transparent); box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 45%, transparent), 0 0 18px 1px color-mix(in srgb, var(--accent) 20%, transparent); }
.pin-box.q.hot { background: color-mix(in srgb, var(--danger-text) 6%, transparent); box-shadow: 0 0 0 1px color-mix(in srgb, var(--danger-text) 45%, transparent), 0 0 18px 1px color-mix(in srgb, var(--danger-text) 18%, transparent); }
.pin { position: absolute; display: flex; align-items: center; gap: 6px; height: 18px; min-width: 18px; max-width: 18px; padding: 0; border: 0; border-radius: 9px; overflow: hidden; background: var(--pin-bg); color: var(--pin-fg); font: 600 11px/18px var(--sans); white-space: nowrap; cursor: pointer; pointer-events: auto; transition: max-width .16s var(--ease), box-shadow .12s; }
.pin::before { content: '?'; flex: none; width: 18px; text-align: center; }
/* A thread is the contents' bubble. A digit here would read as an item's number. */
.pin.t::before { content: ''; width: 8px; height: 8px; margin: 0 5px; border-radius: 2px 2px 2px 0; background: currentColor; }
.pin::after { content: attr(data-t); min-width: 0; padding-right: 9px; overflow: hidden; text-overflow: ellipsis; font-weight: 400; color: var(--fg); }
/* A state sets the pin's colours: its fill, its sign on the fill, and its sign once the pin is open on
   the pane's own colour. :where keeps every state at one weight, so the last that applies wins. */
.pin { --pin-bg: var(--accent-soft); --pin-fg: var(--accent); --pin-open: var(--accent); }
.pin:where(.q) { --pin-bg: var(--danger-soft); --pin-fg: var(--danger-text); --pin-open: var(--danger-text); }
.pin:where(.q.asked) { --pin-bg: var(--warn-soft); --pin-fg: var(--warn-text); --pin-open: var(--warn-text); }
.pin:where(.q.blocking) { --pin-bg: var(--danger-text); --pin-fg: var(--pane); --pin-open: var(--danger-text); }
.pin:where(.q.answered) { --pin-bg: var(--ok-soft); --pin-fg: var(--ok-text); --pin-open: var(--ok-text); }
.pin:where(.new) { --pin-bg: var(--accent-fill); --pin-fg: #fff; --pin-open: var(--accent); }
.pin:is(.hot, :focus-visible) { z-index: 2; max-width: var(--pin-max, 240px); background: var(--pane); color: var(--pin-open); box-shadow: 0 0 0 1px var(--line-strong), var(--shadow); }
/* No room for the words beside the pin: the line's label says them, to its left. */
.pins.tight .pin.hot { max-width: 18px; }
@media (max-width: 760px) {
  .line { top: calc(var(--clear) + 10px); }
  .line-rule { right: 7px; }
  .line-view { right: 6px; }
  /* Too small to hit with a finger: a tap on the line opens the nearest. */
  .line-mark { right: 0; width: 15px; pointer-events: none; }
}

`

/** readMarks, markRects, the line, the pins and openMark. */
export const MARKS_JS = `\
  // ---- marks: every question and thread with a place in the reading, on the line and as pins
  const lineEl = $('#line'), lineBox = $('.line-marks', lineEl), lineView = $('.line-view', lineEl), tipEl = $('#line-tip');
  let marks = [], marksT = 0, lineH = 0, flickF = 0;
  // Threads and questions redraw many times in one update, and a draw measures the reading: it runs once, after them.
  function marksSoon() { clearTimeout(marksT); marksT = setTimeout(drawMarks, 150); }
  /** The element in the reading that shows id: the item, else its block. */
  function placeEl(id) { if (!id) return null; const q = CSS.escape(id); return $('#left [data-node="' + q + '"]') || $('#left [data-block="' + q + '"]') || moreOf(id); }
  /**
   * What a question ('q'), a thread ('t') or a thread on the open file ('f') is about: {el, range},
   * range for quoted words that are still there. Null for the whole document.
   */
  function placeOf(kind, id) {
    let el, range = null;
    if (kind === 'n') el = placeEl(id);
    else if (kind === 'c') { range = composeOn && composeOn.selector.type === 'TextQuoteSelector' ? resolveQuote(composeOn)[0] : null; el = range ? null : composeOn && composeOn.el || placeEl(formFor.node); }
    else if (kind === 'f') { el = $('#viewer-doc [data-region="' + CSS.escape(id) + '"]'); range = el ? null : resolveQuote(answers.comments.find((x) => x.id === id))[0]; }
    else if (kind === 'q') el = $('#left .q-link[data-nav-question="' + CSS.escape(id) + '"]') || placeEl((QBY[id] || {}).about) || placeEl(DATA.qAt[id]);
    else {
      const c = answers.comments.find((x) => x.id === id), sec = c && (DATA.sectionOf[c.node] || c.node); if (!c || sec === DATA.doc) return null;
      if (c.selector && c.selector.type === 'TextQuoteSelector') range = resolveQuote(c).find((r) => left.contains(r.startContainer)) || null;
      el = $('#left [data-region="' + CSS.escape(id) + '"]') || placeEl(c.node) || placeEl(sec);
    }
    return el || range ? { el, range } : null;
  }
  /** Every question and thread: its kind, state and words, and its place. */
  function readMarks() {
    const out = [];
    for (const q of DATA.questions) { const replies = (answers.choices[q.id] || {}).replies || []; out.push({ kind: 'q', id: q.id, state: isAnswered(q.id) ? 'answered' : isAsked(q.id) ? 'asked' : 'open', more: (q.priority === 'blocking' ? ' blocking' : '') + (replies.some((x) => isUnread(x, replies)) ? ' new' : ''), text: String(q.prompt).replace(/\\x60/g, ''), ...placeOf('q', q.id) }); }
    for (const c of answers.comments) {
      // The whole document's conversation is the Agent chat tab: it has no place in the reading.
      const sec = DATA.sectionOf[c.node] || c.node; if (sec === DATA.doc) continue;
      const replies = c.replies || [];
      out.push({ kind: 't', id: c.id, n: 1 + replies.length, state: '', more: replies.some((x) => isUnread(x, replies)) ? ' new' : '', text: String(c.text), ...placeOf('t', c.id) });
    }
    return out;
  }
  /** A mark's words on one line, cut to n characters. */
  const markText = (m, n) => cut(m.text.replace(/\\s+/g, ' ').trim(), n);
  const messages = (m) => plural(m.n, 'message');
  const markName = (m) => (m.kind === 'q' ? 'Question, ' + (m.state === 'open' ? 'needs your answer' : m.state === 'asked' ? 'asked back' : 'answered') + (m.more.includes('blocking') ? ', blocking' : '') : 'Thread, ' + messages(m)) + (m.more.includes('new') ? ', new reply' : '') + ': ' + markText(m, 80);
  /**
   * Where a mark is on screen: a box for each line of its words, else one around its element. Words
   * inside a closed fold have no place of their own, so the nearest element that shows stands in.
   */
  /** The nearest box under the reading that scrolls sideways, from el up, as its left and right on screen. */
  function sideBox(el) {
    if (cvOn()) return null;
    for (let p = el; p && p !== left; p = p.parentElement) if (p.scrollWidth > p.clientWidth && /auto|scroll/.test(getComputedStyle(p).overflowX)) { const s = p.getBoundingClientRect(); return { lo: s.left, hi: s.right }; }
    return null;
  }
  function markRects(m) {
    const r = m.range;
    if (r && !r.startContainer.parentElement.closest('details:not([open])')) {
      const lines = [];
      for (const b of r.getClientRects()) {
        if (b.width < 1) continue;
        const l = lines.find((x) => Math.abs(x.top - b.top) < 4);
        if (l) { l.left = Math.min(l.left, b.left); l.right = Math.max(l.right, b.right); l.bottom = Math.max(l.bottom, b.bottom); }
        else lines.push({ left: b.left, right: b.right, top: b.top, bottom: b.bottom });
      }
      // Words in a box that scrolls sideways end at the box; a line scrolled out of it has no outline.
      const s = sideBox(r.startContainer.parentElement), lo = s ? s.lo : -Infinity, hi = s ? s.hi : Infinity;
      if (lines.length) return lines.map((l) => ({ left: Math.min(Math.max(lo, l.left - 3), hi), right: Math.max(Math.min(hi, l.right + 3), lo), top: l.top - 1, bottom: l.bottom + 1 }));
    }
    let el = r ? r.startContainer.parentElement : m.el;
    // A closed fold still measures what it hides, so its item stands in, else the fold itself.
    for (let d = el, f; d && (f = d.closest('details:not([open])')); d = f.parentElement) if (el !== f && !el.closest('summary')) el = f.closest('[data-node]') || f;
    while (el && el !== left && !el.getClientRects().length) el = el.parentElement;
    if (!el || !left.contains(el) || el === left) return [];
    // A row ends at the reading's edge, and a part of a box that scrolls sideways (a drawing, a
    // table, a diff) ends at that box. Scrolled out of its box, a part keeps its place along the
    // reading but has no outline. On a canvas the reading has no edge: the plane runs on past the view.
    const b = el.getBoundingClientRect(), edge = cvOn() ? Infinity : left.getBoundingClientRect().left + left.clientWidth - 1;
    const s = sideBox(el.parentElement), lo = s ? s.lo : -Infinity, hi = s ? Math.min(edge, s.hi) : edge;
    if (s && (b.right <= s.lo || b.left >= s.hi)) return [{ left: hi, right: hi, top: b.top - 6, bottom: b.bottom + 6 }];
    return [{ left: Math.max(lo, Math.min(b.left - 8, hi)), right: Math.min(b.right + 8, hi), top: b.top - 6, bottom: b.bottom + 6 }];
  }
  /** How far along the reading a point on screen is, 0 to 1: the line's axis. */
  function fracAt(y) { return Math.max(0, Math.min(1, (y - left.getBoundingClientRect().top + left.scrollTop) / (left.scrollHeight || 1))); }
  /** Move the reading so the point at frac along it is mid-screen. */
  function scrub(frac, smooth) { stopFlick(); left.scrollTo({ top: frac * left.scrollHeight - left.clientHeight / 2, behavior: smooth ? glide() : 'auto' }); }
  function drawMarks() {
    clearTimeout(marksT);
    marks = readMarks();
    // A mark with no place (a question about nothing, a thread whose item is gone) sits at the end.
    // On a canvas a mark also has its place across the plane, for the line along the bottom.
    for (const m of marks) { m.rects = markRects(m); m.frac = m.rects.length ? fracAt(m.rects[0].top) : 1; m.px = cvOn() && m.rects.length ? cvAt(m.rects[0].left, 0)[0] : null; }
    marks.sort((a, b) => a.frac - b.frac);
    drawLine(); drawPins(); drawFigurePins(); placePop(); cvDraw();
  }
  function drawLine() {
    lineH = lineEl.clientHeight; lineBox.textContent = '';
    // Marks keep 7 px apart, less when the line is too short for them all. A crowded end pushes the
    // ones before it up, so none falls off the line.
    const gap = Math.min(7, lineH / (marks.length || 1)); let y = -gap;
    const ys = marks.map((m) => (y = Math.max(m.frac * lineH, y + gap)));
    y = lineH + gap; for (let i = ys.length; i--;) y = ys[i] = Math.min(ys[i], y - gap);
    marks.forEach((m, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.tabIndex = -1; b.className = 'line-mark ' + m.kind + ' ' + m.state + m.more;
      b.dataset.i = String(i); b.style.top = ys[i] + 'px'; b.setAttribute('aria-label', markName(m)); b.appendChild(document.createElement('i'));
      lineBox.appendChild(b);
    });
    drawView();
  }
  /** The span of the reading now in view. */
  function drawView() {
    const sh = left.scrollHeight || 1;
    lineView.style.top = (left.scrollTop / sh) * lineH + 'px'; lineView.style.height = Math.max(14, (left.clientHeight / sh) * lineH) + 'px';
  }
  left.addEventListener('scroll', () => { drawView(); if (!press && !tipTap) hideTip(); }, { passive: true });
  // A drawing that scrolls sideways moves its parts under their marks.
  document.addEventListener('scroll', (e) => { if (e.target.nodeType === 1 && e.target !== left && left.contains(e.target)) marksSoon(); }, true);
  function pinEl(m, i) {
    const pin = document.createElement('button'); pin.type = 'button'; pin.tabIndex = -1; pin.className = 'pin ' + m.kind + ' ' + m.state + m.more;
    pin.dataset.i = String(i); pin.dataset.t = (m.kind === 't' ? messages(m) + ' · ' : '') + markText(m, 90); pin.setAttribute('aria-label', markName(m)); return pin;
  }
  function drawPins() {
    const inner = $('.left-inner'); let layer = $(':scope > .pins', inner);
    if (!layer) { layer = document.createElement('div'); layer.className = 'pins'; inner.appendChild(layer); }
    const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'); svg.setAttribute('aria-hidden', 'true');
    // On a canvas the pins sit in each card's own margin, and the plane is scaled by z.
    const ib = inner.getBoundingClientRect(), phone = phoneMq.matches, conv = $('#conv'), cv = cvOn(), z = cv ? cvZ : 1;
    // A pin sits in the margin and opens to the right, as far as the reading goes and no further
    // than a floating conversation. It never passes the reading's edge, which would let it scroll sideways.
    const edge = Math.min(left.getBoundingClientRect().right, floats('right') && isOpen('right') && !phone ? conv.getBoundingClientRect().left : Infinity) - (phone ? 1 : 6);
    const x = Math.min(ib.width + (phone ? 2 : 16), edge - ib.left - 18);
    const max = cv ? 240 : Math.max(18, Math.min(240, edge - ib.left - x));
    layer.style.setProperty('--pin-max', max + 'px'); layer.classList.toggle('tight', max < 160);
    const parts = [svg], last = new Map();
    const px = (el, l, t, w, h) => { el.style.left = l / z + 'px'; el.style.top = t / z + 'px'; if (w != null) { el.style.width = w / z + 'px'; el.style.height = h / z + 'px'; } };
    marks.map((m, i) => ({ m, i, rs: m.rects.filter((r) => r.bottom - r.top > 2 && r.right > r.left) })).filter((p) => p.rs.length).sort((a, b) => a.rs[0].top - b.rs[0].top).forEach(({ m, i, rs }) => {
      const card = cv && (m.range ? m.range.startContainer.parentElement : m.el).closest('.left-inner > *'), cr = card && card.getBoundingClientRect();
      const at = cr ? cr.right - ib.left + 10 * z : x * z, y = Math.max(rs[0].top - ib.top, (last.get(card) ?? -99 * z) + 24 * z); last.set(card, y);
      const pin = pinEl(m, i); px(pin, at, y);
      parts.push(pin);
      for (const r of rs) { const box = document.createElement('i'); box.className = 'pin-box ' + m.kind; box.dataset.i = String(i); px(box, r.left - ib.left, r.top - ib.top, r.right - r.left, r.bottom - r.top); parts.push(box); }
      if (phone) return;
      // The hairline leaves quoted words under their last line and an item along its outline's top,
      // so it strikes through neither the words nor what sits beside the item.
      const end = m.range ? rs[rs.length - 1] : rs[0], sx = (end.right - ib.left) / z, sy = ((m.range ? end.bottom : end.top) - ib.top) / z, ty = y / z + 9, col = cr ? (cr.right - ib.left) / z : Math.max(sx, ib.width), xp = at / z;
      const p = document.createElementNS(NS, 'path'); p.setAttribute('d', 'M' + sx + ' ' + sy + ' L' + col + ' ' + sy + ' C' + (col + 8) + ' ' + sy + ' ' + (xp - 8) + ' ' + ty + ' ' + xp + ' ' + ty);
      p.setAttribute('class', m.kind); p.dataset.i = String(i); svg.appendChild(p);
    });
    layer.replaceChildren(...parts);
  }
  /** A pin, its outline and its hairline light up together. */
  const hotPin = (e, on) => {
    const b = e.target.closest && e.target.closest('.pin'); if (!b) return;
    $$('.pins [data-i="' + b.dataset.i + '"]').forEach((x) => x.classList.toggle('hot', on));
    if (!on) hideTip(); else if (b.parentElement.classList.contains('tight') && e.pointerType === 'mouse') showTip(b, true);
  };
  left.addEventListener('pointerover', (e) => hotPin(e, true));
  left.addEventListener('pointerout', (e) => hotPin(e, false));
  // The pins are redrawn when the reading changes size: a fold opens, a pane takes room, the text wraps.
  // A rewrite replaces the column the observer watches, so swapDoc watches the new one.
  const marksRo = new ResizeObserver(marksSoon);
  // The reading has moved aside for the conversation, or back.
  left.addEventListener('transitionend', (e) => { if (e.target === left) drawMarks(); });
  function watchMarks() { marksRo.disconnect(); marksRo.observe(left); marksRo.observe($('.left-inner')); }
  watchMarks();
  // ---- Show in page: the one way to a place in the reading, for pins, the line, contents rows,
  // threads, questions and the selected item
  /**
   * Bring a place into view and flash it: placeOf's, an item's ('n'), or what the open comment form is on ('c').
   * Its folds open. It lands mid-screen, or at the top when it is taller than the screen. Under a
   * conversation that covers the reading, the conversation drops to the lower half first. A place in
   * the expanded figure shows there; for any other the figure closes.
   */
  function showInPage(kind, id) {
    stopFlick();
    // A canvas does not drop the conversation to the lower half: it brings the place into the part of the view the conversation leaves clear.
    const file = kind === 'f' || body.classList.contains('viewing'), part = figureFor(kind, id), peek = () => body.classList.toggle('peek', !file && isOpen('right') && floats('right') && !aside('right') && !cvOn());
    if (part) { peek(); popFor(part); showInFigure(part); return; }
    let p = placeOf(kind, id), at = p && (p.range ? p.range.startContainer.parentElement : p.el); if (!at) return;
    // A part of a drawing shows with its callout; words in its detail are found again where the callout holds them.
    if (!file && popFor(at.closest('.at-node') || (p.range ? null : at)) && p.range) { p = placeOf(kind, id); at = p.range.startContainer.parentElement; }
    for (let d = at.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
    revealNode(at); peek();
    if (pop && !file && (pop.at === at || pop.el.contains(at))) { if (!cvOn()) at.scrollIntoView({ block: 'nearest', inline: 'center' }); placePop(); showPop(); if (!p.range) { flashPlace(at); return; } }
    else if (cvOn() && !file) cvShow(at);
    else {
      const box = file ? $('#viewer-doc') : left, cs = getComputedStyle(box), room = box.clientHeight - (parseFloat(cs.scrollPaddingTop) || 0) - (parseFloat(cs.scrollPaddingBottom) || 0);
      at.scrollIntoView({ block: at.getBoundingClientRect().height > room ? 'start' : 'center', behavior: glide() });
    }
    if (p.range) { paintQuotes(id); setTimeout(() => paintQuotes(), 1200); return; }
    flashPlace(at);
  }
  /** Open the callout of a part, or of a fold in a drawing's index, and select its item. True when it is open. */
  function popFor(el) {
    const id = el && (el.dataset.more || el.dataset.node || el.dataset.select); if (!id || !popAt(id)) return false;
    if (selected === id || DATA.sectionOf[selected] === id) openMore(selected); else select(id, { from: 'none' });
    return true;
  }
  function flashPlace(at) { at.classList.remove('goto-flash'); void at.getBoundingClientRect(); at.classList.add('goto-flash'); setTimeout(() => at.classList.remove('goto-flash'), 1700); }
  // Capture: a thread's row does not also open under its control.
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-show]'); if (b) { e.stopPropagation(); const of = b.dataset.show.match(/^(.):(.*)$/s); if (of) showInPage(of[1], of[2]); } }, true);
  // The lowered conversation comes back up from a press on its head, or as the reader types in it.
  $('#conv').addEventListener('click', (e) => { const grab = e.target.closest('.conv-grab'); if (grab || e.target.closest('.conv-head')) body.classList.remove('peek'); if (grab) $('#tab-' + tab).focus({ preventScroll: true }); });
  $('#conv').addEventListener('focusin', (e) => { if (e.target.matches('textarea')) body.classList.remove('peek'); });
  /** Open a mark: its question or its thread in the conversation, and its place in the reading. */
  function openMark(m) {
    if (!m) return;
    hideTip(); folds.forEach((f) => f.close()); figureFor(m.kind, m.id);
    if (m.kind === 't') goToThread(m.id);
    else { const on = (QBY[m.id] || {}).about; if (on && DATA.sectionOf[on]) select(on, { from: 'left', open: false }); showQuestion(m.id); }
    showInPage(m.kind, m.id);
  }
  left.addEventListener('click', (e) => { const b = e.target.closest('.pin'); if (b) { e.stopPropagation(); openMark(marks[b.dataset.i]); } }, true);
  // ---- the line under a pointer: a press on a mark opens it, a press elsewhere goes there, a drag
  // scrubs the reading and names what it passes. A finger opens the nearest mark, since they are small,
  // and its swipe scrolls the reading as it does beside the line.
  /** The label of a mark on the line, or, beside, of a pin with no room for its own. */
  function showTip(b, beside) {
    const m = marks[b.dataset.i]; if (!m) return;
    tipOn = null; tipTap = false; tipEl.textContent = markName(m); tipEl.hidden = false;
    const r = b.getBoundingClientRect();
    tipEl.style.right = innerWidth - (beside ? r.left - 8 : lineEl.getBoundingClientRect().left - 10) + 'px';
    tipEl.style.top = Math.max(10, Math.min(r.top + r.height / 2 - tipEl.offsetHeight / 2, innerHeight - tipEl.offsetHeight - 10)) + 'px';
  }
  function hideTip() { tipEl.hidden = true; tipOn = null; tipTap = false; }
  // The tip of a part of a drawing (data-tip): a label that is cut, a chart's value. The page's own,
  // since a browser's stays up after the pointer has gone. It goes with the pointer or the focus,
  // and as anything scrolls or the window loses the focus. A finger has no hover: a tap shows it,
  // beside what the tap opens, until the next touch. It moves with its part as the reading scrolls,
  // since what the tap opens may scroll the reading.
  let tipOn = null, tipTap = false, tapBy = '';
  function partTip(el, tap) {
    if (el === tipOn) return; if (!el) { hideTip(); return; }
    tipOn = el; tipTap = !!tap; tipEl.textContent = el.dataset.tip; tipEl.hidden = false; placePartTip();
  }
  /** Over its part, else under it; gone once the part is out of view. */
  function placePartTip() {
    const r = tipOn.getBoundingClientRect(); if (!tipOn.isConnected || r.bottom <= 0 || r.top >= innerHeight) { hideTip(); return; }
    const w = tipEl.offsetWidth, h = tipEl.offsetHeight, x = Math.max(8, Math.min((r.left + r.right - w) / 2, innerWidth - w - 8));
    tipEl.style.right = innerWidth - x - w + 'px'; tipEl.style.top = (r.top - h - 6 > 8 ? r.top - h - 6 : Math.min(r.bottom + 6, innerHeight - h - 8)) + 'px';
  }
  document.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') partTip(e.target.closest('[data-tip]')); });
  document.addEventListener('pointerdown', (e) => { tapBy = e.pointerType; if (tapBy !== 'mouse' || tipTap) partTip(null); }, true);
  document.addEventListener('click', (e) => { if (e.detail && tapBy && tapBy !== 'mouse') partTip(e.target.closest('[data-tip]'), true); });
  document.documentElement.addEventListener('pointerleave', () => { if (!tipTap) partTip(null); });
  document.addEventListener('focusin', (e) => partTip(e.target.matches('[data-tip]:focus-visible') ? e.target : null));
  addEventListener('blur', () => partTip(null));
  document.addEventListener('scroll', () => { if (tipTap) placePartTip(); else partTip(null); }, true);
  function markAt(y, within) {
    let best = null, d = within;
    for (const b of $$('.line-mark', lineEl)) { const r = b.getBoundingClientRect(); const off = Math.abs(r.top + r.height / 2 - y); if (off < d) { d = off; best = b; } }
    return best;
  }
  const lineFrac = (y) => { const r = lineEl.getBoundingClientRect(); return (y - r.top) / r.height; };
  let press = null, upAt = -1e9;
  /**
   * A flick of a finger that scrolled on the line: the reading glides on and slows, as it does under
   * the finger. Any other scroll, a press or a key stops it.
   */
  function flick(v) {
    let t = performance.now(), top = left.scrollTop, seen = top;
    const step = (now) => {
      if (Math.abs(left.scrollTop - seen) > 1) { flickF = 0; return; }
      const dt = Math.max(0, now - t); v *= 0.993 ** dt; top += v * dt; t = now; left.scrollTop = top; seen = left.scrollTop;
      flickF = Math.abs(v) > 0.02 ? requestAnimationFrame(step) : 0;
    };
    flickF = requestAnimationFrame(step);
  }
  function stopFlick() { cancelAnimationFrame(flickF); flickF = 0; }
  addEventListener('pointerdown', stopFlick, true);
  addEventListener('keydown', stopFlick, true);
  lineEl.addEventListener('pointerdown', (e) => {
    // One finger at a time: a second one on the line does not take over the first.
    if (e.button || press || !e.isPrimary) return;
    // A finger scrolls the reading from the line as from anywhere else. It scrubs only from the span in
    // view, or after a hold. A mouse or a pen scrubs from anywhere on the line.
    const finger = e.pointerType === 'touch', v = lineView.getBoundingClientRect(), onView = finger ? e.clientY > v.top - 12 && e.clientY < v.bottom + 12 : e.target === lineView;
    // On a canvas the span in view is a handle: dragging it moves the plane by as much.
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, top: left.scrollTop, t: e.timeStamp, v: 0, moved: false, touch: e.pointerType !== 'mouse', pan: finger && !onView, grab: cvOn() && onView ? left.scrollTop : null };
    const p = press; if (p.pan) p.hold = setTimeout(() => { if (!p.moved) { p.pan = false; lineEl.classList.add('held'); } }, 300);
    try { lineEl.setPointerCapture(e.pointerId); } catch {}
    e.preventDefault();
  });
  lineEl.addEventListener('pointermove', (e) => {
    if (!press) { if (e.pointerType === 'mouse') { const b = markAt(e.clientY, 6); if (b) showTip(b); else hideTip(); } return; }
    if (e.pointerId !== press.id) return;
    // A move either way is not a press: a sideways swipe that starts on the line opens nothing.
    if (Math.abs(e.clientY - press.y) > 8 || Math.abs(e.clientX - press.x) > 8) press.moved = true;
    if (!press.moved) return;
    if (press.pan) {
      const top = left.scrollTop, dt = e.timeStamp - press.t; left.scrollTop = press.top + press.y - e.clientY;
      if (dt > 0) { press.v = 0.8 * ((left.scrollTop - top) / dt) + 0.2 * press.v; press.t = e.timeStamp; }
      return;
    }
    if (press.grab != null) { left.scrollTop = press.grab + ((e.clientY - press.y) / lineH) * left.scrollHeight; return; }
    scrub(lineFrac(e.clientY));
    const b = markAt(e.clientY, 16); if (b) showTip(b); else hideTip();
  });
  const unpress = () => { const p = press; press = null; clearTimeout(p.hold); lineEl.classList.remove('held'); hideTip(); return p; };
  lineEl.addEventListener('pointerup', (e) => {
    if (!press || e.pointerId !== press.id) return; const p = unpress(); upAt = e.timeStamp;
    if (p.pan && p.moved) { if (e.timeStamp - p.t < 100) flick(p.v); return; }
    // A finger's tap on the canvas's handle still opens the nearest mark: only its drag moves the plane.
    if (p.moved || (p.grab != null && !p.touch)) return;
    const b = markAt(e.clientY, p.touch ? 34 : 6);
    if (b) openMark(marks[b.dataset.i]); else if (!p.touch) scrub(lineFrac(e.clientY), true);
  });
  lineEl.addEventListener('pointercancel', (e) => { if (press && e.pointerId === press.id) unpress(); });
  // A press can end with no pointerup: the window loses the focus, or the browser lets go of the capture.
  // The line lets go of it too, or it would take no other press.
  lineEl.addEventListener('lostpointercapture', (e) => { if (press && e.pointerId === press.id) unpress(); });
  addEventListener('blur', () => { if (press) unpress(); });
  lineEl.addEventListener('pointerleave', () => { if (!press) hideTip(); });
  // A mark pressed from the keyboard or by a screen reader has no pointer: its click opens it. The
  // click that follows a pointer's press, a few ms later for a finger, does not open it again.
  lineEl.addEventListener('click', (e) => { const b = e.target.closest('.line-mark'); if (b && e.timeStamp - upAt > 500) openMark(marks[b.dataset.i]); });

`
