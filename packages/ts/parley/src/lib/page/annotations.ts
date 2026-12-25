/** Comments on selected words: the popover that starts one, the painted quotes, and the hover card over them. */

/** The popover with its form. */
export const ANNO_HTML = `<div id="anno" class="anno" hidden>
  <button type="button" id="anno-start"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z" stroke-linejoin="round"/></svg>Comment</button>
  <form id="anno-form" hidden><div class="anno-head"><div class="anno-quote" id="anno-quote"></div><button type="button" id="anno-move" class="anno-move" aria-label="Move the comment box" title="Drag, or use the arrow keys, to move the box"><svg width="12" height="14" viewBox="0 0 12 14" fill="currentColor" aria-hidden="true"><circle cx="4" cy="3" r="1.3"/><circle cx="8" cy="3" r="1.3"/><circle cx="4" cy="7" r="1.3"/><circle cx="8" cy="7" r="1.3"/><circle cx="4" cy="11" r="1.3"/><circle cx="8" cy="11" r="1.3"/></svg></button></div><textarea id="anno-text" rows="3" placeholder="About these words…"></textarea><div class="anno-row"><button type="button" id="anno-cancel" class="quiet">Cancel</button><button type="submit" class="quiet" value="draft" title="Keep it to yourself for now; Send it later">Save draft</button><button type="submit" class="primary" value="send"><span class="if-served">Send to agent</span><span class="if-static">Add comment</span></button></div></form>
</div>`

/** Painted quotes and the popover. */
export const ANNO_CSS = `\
/* Inline annotations on selected text */
::highlight(parley-anno) { background: color-mix(in srgb, var(--warn) 26%, transparent); text-decoration: underline wavy var(--warn); }
::highlight(parley-anno-hot) { background: color-mix(in srgb, var(--warn) 52%, transparent); }
.anno { position: fixed; z-index: 46; background: var(--pane); border: 1px solid var(--line-strong); border-radius: 999px; box-shadow: var(--shadow); padding: 3px; font-size: 13px; }
.anno:has(#anno-form:not([hidden])) { border-radius: var(--radius); padding: 10px; max-width: 380px; }
#anno-start { display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px 5px 10px; border: 0; border-radius: 999px; background: var(--fg); color: var(--pane); font-weight: 600; cursor: pointer; }
.anno-head { display: flex; gap: 6px; align-items: flex-start; margin: 0 0 8px; }
.anno-quote { flex: 1; min-width: 0; font: 11.5px var(--mono); color: var(--muted); background: var(--hi); border-radius: 4px; padding: 2px 8px; max-height: 60px; overflow: hidden; white-space: pre-wrap; }
.anno-move { flex: none; padding: 2px 4px; border: 0; background: none; color: var(--muted); cursor: grab; touch-action: none; }
.anno-move:hover { color: var(--fg); background: var(--code-bg); }
.anno-row { display: flex; gap: 6px; justify-content: flex-end; margin-top: 8px; }
.anno textarea { width: 340px; }
`

/** Resolving, painting and creating quote comments. */
export const ANNOTATIONS_JS = `\
  // ---- inline annotations: a comment on selected words, stored as a W3C TextQuoteSelector on its node
  const SUPPORTS_HL = 'highlights' in CSS && typeof Highlight === 'function';
  /**
   * The places that show a node, each as {root, pred}. A step's text inside a <pre> is several
   * segments (nested steps split it), so the whole <pre> is the root and pred keeps only the
   * segments the step covers; that way context runs across segment boundaries.
   */
  function stepScope(pre, id) {
    return { root: pre, pred: (n) => { const seg = n.parentElement.closest('.seg'); return !!seg && seg.dataset.steps.split(' ').includes(id); } };
  }
  function scopesFor(id) {
    const out = $$('[data-node="' + CSS.escape(id) + '"], [data-block="' + CSS.escape(id) + '"]').filter((el) => !el.closest('#nav')).map((root) => ({ root }));
    for (const pre of new Set($$('.seg[data-steps~="' + CSS.escape(id) + '"]').map((seg) => seg.closest('pre')))) out.push(stepScope(pre, id));
    return out;
  }
  function textNodesOf(scope) {
    const out = []; const w = document.createTreeWalker(scope.root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest('textarea, .comments, .sources, .badge, script, .ln') || (scope.pred && !scope.pred(n))) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
    for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n);
    return out;
  }
  function flatten(scope) {
    const nodes = textNodesOf(scope); let text = ''; const spans = [];
    for (const n of nodes) { spans.push({ node: n, start: text.length }); text += n.data; }
    return { text, spans };
  }
  function rangeFromOffsets(flat, start, end) {
    const locate = (off, isEnd) => { for (let i = flat.spans.length - 1; i >= 0; i--) { const sp = flat.spans[i]; if (off > sp.start || (off === sp.start && (!isEnd || i === 0))) return [sp.node, off - sp.start]; } return [flat.spans[0].node, 0]; };
    const r = document.createRange(); const [sn, so] = locate(start, false); const [en, eo] = locate(end, true); r.setStart(sn, so); r.setEnd(en, eo); return r;
  }
  function findInText(text, sel, strict) {
    const hits = []; let from = 0;
    for (;;) { const i = text.indexOf(sel.exact, from); if (i < 0) break; hits.push(i); from = i + 1; }
    if (!strict) return hits.slice(0, 1);
    return hits.filter((i) => (!sel.prefix || text.slice(0, i).endsWith(sel.prefix)) && (!sel.suffix || text.slice(i + sel.exact.length).startsWith(sel.suffix)));
  }
  /**
   * Every live Range for a comment's quote across the pane elements that show its node.
   * Context (prefix and suffix) must match first; only when the words moved does the bare
   * quote count, so the same phrase elsewhere on the page is not painted by mistake.
   */
  function resolveQuote(c) {
    const scopes = scopesFor(c.node).map((sc) => flatten(sc)).filter((f) => f.spans.length);
    for (const strict of [true, false]) {
      const out = [];
      for (const flat of scopes) for (const i of findInText(flat.text, c.selector, strict)) { const r = rangeFromOffsets(flat, i, i + c.selector.exact.length); if (rangeText(r) === c.selector.exact) out.push(r); }
      if (out.length) return out;
    }
    return [];
  }
  // A step's text is split around nested steps, so a match in the flattened text can straddle a
  // gap; only a range whose live DOM text (badges aside) equals the quote is painted.
  function rangeText(r) { const frag = r.cloneContents(); frag.querySelectorAll('.badge').forEach((b) => b.remove()); return frag.textContent; }
  /** The offset of a DOM point within a flattened scope; -1 when the point is in text the flattening skips. */
  function offsetIn(flat, container, offset) {
    if (container.nodeType === 3) {
      const sp = flat.spans.find((x) => x.node === container); if (sp) return sp.start + offset;
      // Inside skipped text (a badge): the first kept node after it.
      const after = flat.spans.find((x) => container.compareDocumentPosition(x.node) & Node.DOCUMENT_POSITION_FOLLOWING); return after ? after.start : flat.text.length;
    }
    const child = container.childNodes[offset];
    if (!child) return flat.text.length;
    const sp = flat.spans.find((x) => child === x.node || child.contains(x.node) || (child.compareDocumentPosition(x.node) & Node.DOCUMENT_POSITION_FOLLOWING));
    return sp ? sp.start : flat.text.length;
  }
  // Every painted quote with its ranges, for hit-testing: the Highlight API draws no elements to hover.
  let painted = [];
  function paintQuotes(hot) {
    if (!SUPPORTS_HL) return;
    const all = [], hotRanges = [];
    painted = [];
    for (const c of answers.comments) { if (!c.selector || c.selector.type !== 'TextQuoteSelector') continue; const rs = resolveQuote(c); if (rs.length) painted.push({ id: c.id, ranges: rs }); (c.id === hot ? hotRanges : all).push(...rs); }
    CSS.highlights.set('parley-anno', new Highlight(...all));
    CSS.highlights.set('parley-anno-hot', new Highlight(...hotRanges));
  }
  // Where a selection lands: the innermost step under it, else the nearest node, else the block.
  function targetOf(range) {
    let el = range.commonAncestorContainer; if (el.nodeType !== 1) el = el.parentElement;
    if (!el || el.closest('#nav, textarea, input, .comments, .anno, .questions, .sources')) return null;
    const seg = el.closest('.seg[data-steps]'); if (seg) { const steps = seg.dataset.steps.split(' '); const id = steps[steps.length - 1]; return { id, scope: stepScope(seg.closest('pre'), id) }; }
    const node = el.closest('[data-node]'); if (node) return { id: node.dataset.node, scope: { root: node } };
    const block = el.closest('[data-block]'); if (block) return { id: block.dataset.block, scope: { root: block } };
    return null;
  }
  // The quote is read from the flattened text (badges and chrome excluded), between the DOM
  // points of the selection, so dragging across a step number still yields clean words.
  function selectorFor(range, scope, nodeId) {
    const flat = flatten(scope);
    let start = offsetIn(flat, range.startContainer, range.startOffset);
    let end = offsetIn(flat, range.endContainer, range.endOffset);
    if (start < 0 || end < 0 || end <= start) { const t = range.toString().trim(); start = flat.text.indexOf(t); end = start + t.length; }
    if (start < 0 || end <= start) return null;
    while (start < end && /\\s/.test(flat.text[start])) start++;
    while (end > start && /\\s/.test(flat.text[end - 1])) end--;
    const exact = flat.text.slice(start, end);
    if (!exact) return null;
    const sel = { type: 'TextQuoteSelector', exact };
    // Context only when the words appear more than once across everything that shows this node
    // (the SQL and its explanation, say), so a unique quote stays short.
    const total = scopesFor(nodeId).reduce((n, sc) => n + flatten(sc).text.split(exact).length - 1, 0);
    if (total > 1) {
      const prefix = flat.text.slice(Math.max(0, start - 24), start), suffix = flat.text.slice(end, end + 24);
      if (prefix) sel.prefix = prefix; if (suffix) sel.suffix = suffix;
    }
    return sel;
  }
  const anno = $('#anno'); let pendingSel = null;
  // A region's form closing from inside it puts focus back on the image's button.
  function hideAnno() { const back = pendingSel && pendingSel.back, had = anno.contains(document.activeElement); anno.hidden = true; $('#anno-form').hidden = true; $('#anno-start').hidden = false; pendingSel = null; $$('.region.draft').forEach((b) => b.remove()); if (back && had && back.isConnected) back.focus({ preventScroll: true }); }
  document.addEventListener('selectionchange', () => {
    if (!$('#anno-form').hidden) return;
    const s = document.getSelection();
    if (!s || s.isCollapsed || !s.rangeCount) { if (pendingSel) hideAnno(); return; }
    const range = s.getRangeAt(0); const text = range.toString().trim(); if (!text) { hideAnno(); return; }
    const target = targetOf(range); if (!target) { hideAnno(); return; }
    const sel = selectorFor(range, target.scope, target.id); if (!sel) { hideAnno(); return; }
    pendingSel = { node: target.id, selector: sel, range: range.cloneRange(), rect: range.getBoundingClientRect() };
    const r = pendingSel.rect; anno.hidden = false;
    const w = anno.offsetWidth || 110;
    anno.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    anno.style.top = Math.max(8, r.top - anno.offsetHeight - 8) + 'px';
  });
  $('#anno-start').addEventListener('mousedown', (e) => e.preventDefault());
  /** Where the box anchors: the selected words or the marked region, as they sit now. */
  function anchorRect() { const a = pendingSel.range || pendingSel.el; const r = a && a.getBoundingClientRect(); return r && (r.width || r.height) ? r : pendingSel.rect; }
  /** Place a fixed box at x, y, kept inside the window. */
  function placeAt(el, x, y) {
    const w = el.offsetWidth, h = el.offsetHeight;
    el.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, x)) + 'px'; el.style.top = Math.max(8, Math.min(window.innerHeight - h - 8, y)) + 'px';
  }
  /** A spot for a w x h box off the rect r: below it, else above, else beside it, so it does not cover the words. */
  function offRect(r, w, h) {
    const x = r.left + r.width / 2 - w / 2, W = window.innerWidth, H = window.innerHeight;
    if (r.bottom + h + 16 <= H) return [x, r.bottom + 8];
    if (r.top - h - 16 >= 0) return [x, r.top - h - 8];
    if (r.right + w + 16 <= W) return [r.right + 8, r.top];
    if (r.left - w - 16 >= 0) return [r.left - w - 8, r.top];
    return [x, r.bottom + 8];
  }
  // moved: the reviewer moved the box. boxAt: where each comment's box was moved, by comment id, kept
  // only in this page's memory. A move is the reviewer's own: it is never saved or sent, so it does
  // not move the box for anyone else.
  let moved = false;
  const boxAt = new Map();
  /** Open the comment form for pendingSel: a quote of selected words, or a region of an image. */
  function showAnnoForm(label) {
    $('#anno-quote').textContent = label;
    anno.hidden = false; $('#anno-start').hidden = true; $('#anno-form').hidden = false; $('#anno-text').value = '';
    moved = false; const [x, y] = offRect(anchorRect(), anno.offsetWidth, anno.offsetHeight); placeAt(anno, x, y);
    $('#anno-text').focus();
  }
  /**
   * A moved box's offset from the words as the page paints them (the saved quote, trimmed), the
   * same range the hover card measures from. Only quotes keep one: no card reads a region's.
   */
  function boxOffset(sel) {
    const at = sel.range.getBoundingClientRect(), b = anno.getBoundingClientRect();
    const d = (r) => Math.abs(r.top - at.top) + Math.abs(r.left - at.left);
    const r = resolveQuote(sel).map((x) => x.getBoundingClientRect()).sort((p, q) => d(p) - d(q))[0] || at;
    return { dx: Math.round(b.left - r.left), dy: Math.round(b.top - r.top) };
  }
  /** The handle that matches sel in host moves host: drag it, or focus it and use the arrow keys (Shift for a bigger step). */
  function moveHandle(host, sel, move) {
    let grab = null;
    host.addEventListener('pointerdown', (e) => { const g = e.target.closest(sel); if (!g || e.button) return; e.preventDefault(); try { g.setPointerCapture(e.pointerId); } catch {} const b = host.getBoundingClientRect(); grab = [e.clientX - b.left, e.clientY - b.top]; });
    host.addEventListener('pointermove', (e) => { if (grab) move(e.clientX - grab[0], e.clientY - grab[1]); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) host.addEventListener(t, () => { grab = null; });
    host.addEventListener('keydown', (e) => {
      const k = e.target.closest(sel) && { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!k) return;
      e.preventDefault(); e.stopPropagation(); const n = e.shiftKey ? 40 : 10; const b = host.getBoundingClientRect(); move(b.left + k[0] * n, b.top + k[1] * n);
    });
  }
  moveHandle(anno, '#anno-move', (x, y) => { placeAt(anno, x, y); moved = true; });
  $('#anno-start').addEventListener('click', () => { if (pendingSel) showAnnoForm('“' + pendingSel.selector.exact + '”'); });
  $('#anno-cancel').addEventListener('click', hideAnno);
  $('#anno-form').addEventListener('submit', (e) => {
    e.preventDefault(); const text = $('#anno-text').value.trim(); if (!text || !pendingSel) return;
    const now = new Date().toISOString(); const draft = e.submitter && e.submitter.value === 'draft';
    const sel = pendingSel; const node = sel.node; const cid = 'c' + rid();
    const box = moved && sel.range ? boxOffset(sel) : null;
    hideAnno(); document.getSelection()?.removeAllRanges();
    const add = (crop) => {
      if (box) boxAt.set(cid, box);
      answers.comments.push({ id: cid, node, selector: sel.selector, ...(crop ? { crop } : {}), text, at: now, ...(draft ? {} : { sent: now }) });
      renderComments(); DATA.questions.forEach((q) => markAnswered(q.id)); save(); if (!node.startsWith('f:')) select(node, { from: 'left' }); if (!draft) notice(sentNote());
    };
    // A region comment saves its snapshot first, so the agent never reads the comment without it.
    if (sel.crop) sel.crop.then((blob) => (blob ? uploadCrop(cid, blob) : null)).then(add); else add(null);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !anno.hidden) hideAnno();
    // c: the keyboard way to comment on the selected words.
    if (e.key === 'c' && !e.metaKey && !e.ctrlKey && !e.altKey && pendingSel && pendingSel.selector.exact && $('#anno-form').hidden && !e.target.matches('textarea, input, select') && !overlayOpen()) { e.preventDefault(); showAnnoForm('“' + pendingSel.selector.exact + '”'); }
  });
  document.addEventListener('click', (e) => {
    const j = e.target.closest('[data-jump]'); if (!j) return;
    e.stopPropagation();
    const c = answers.comments.find((x) => x.id === j.dataset.jump); if (!c) return;
    const rs = resolveQuote(c); if (!rs.length) return;
    paintQuotes(c.id); setTimeout(() => paintQuotes(), 1200);
    const el = rs[0].startContainer.parentElement; revealNode(el); el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, true);
  document.addEventListener('mouseover', (e) => { const li = e.target.closest('li[data-comment]'); if (li) paintQuotes(li.dataset.comment); });
  document.addEventListener('mouseout', (e) => { const li = e.target.closest('li[data-comment]'); if (li) paintQuotes(); });
`

/** The hover card over painted words, and the click through to the thread. */
export const QUOTED_WORDS_JS = `\
  // ---- quoted words: hover shows the chain under them, a click goes to the thread in the conversation pane
  const qpop = document.createElement('div'); qpop.className = 'qpop'; qpop.hidden = true; document.body.appendChild(qpop);
  let qpopFor = null, qpopAt = null, qpopHideT = 0, qpopRaf = 0, qpopMoved = false;
  function quoteAt(x, y) {
    for (const p of painted) for (const r of p.ranges) for (const b of r.getClientRects()) if (x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) return { id: p.id, rect: b, range: r };
    return null;
  }
  function clip(t) { return t.length > 220 ? t.slice(0, 217) + '…' : t; }
  function showQpop(hit) {
    const c = answers.comments.find((x) => x.id === hit.id); if (!c) return;
    const sameWords = answers.comments.filter((x) => x.selector && x.node === c.node && x.selector.exact === c.selector.exact);
    qpop.innerHTML = '<button type="button" class="anno-move qpop-move" aria-label="Move the card" title="Drag, or use the arrow keys, to move the card">' + $('#anno-move').innerHTML + '</button>' + sameWords.map((t) => '<div class="qpop-thread" data-thread="' + esc(t.id) + '">' + [{ from: 'reviewer', text: t.text, at: t.at }].concat(t.replies || []).map((m, _, all) => msgHtml({ ...m, text: clip(m.text), plain: true }, undefined, all)).join('') + '<div class="qpop-foot"><button type="button" class="quiet" data-open-thread="' + esc(t.id) + '">Open thread</button></div></div>').join('');
    qpop.hidden = false; qpopFor = hit.id; qpopAt = hit.range; paintQuotes(hit.id);
    // A card or box the reviewer moved in this page shows where it sat; else the card sits off the
    // hovered line. Placement is local to this page and never saved.
    const box = boxAt.get(hit.id), a = box && hit.range.getBoundingClientRect(); qpopMoved = !!a;
    const [x, y] = a ? [a.left + box.dx, a.top + box.dy] : offRect(hit.rect, qpop.offsetWidth, qpop.offsetHeight);
    placeAt(qpop, x, y);
  }
  // The card's handle moves it out of the way; the place is kept for these words in this page only.
  moveHandle(qpop, '.qpop-move', (x, y) => {
    placeAt(qpop, x, y); qpopMoved = true;
    const a = qpopAt.getBoundingClientRect(), b = qpop.getBoundingClientRect();
    boxAt.set(qpopFor, { dx: Math.round(b.left - a.left), dy: Math.round(b.top - a.top) });
  });
  function hideQpop() { if (qpop.hidden) return; qpop.hidden = true; qpopFor = qpopAt = null; body.classList.remove('over-quote'); paintQuotes(); }
  function goToThread(id) {
    const c = answers.comments.find((x) => x.id === id); if (!c) return;
    if (c.node.startsWith('f:')) { hideQpop(); flashThread(id); return; }
    hideQpop(); select(c.node, { from: 'left' });
    const li = $('li[data-comment="' + CSS.escape(id) + '"]'); if (!li) return;
    reveal(li);
    li.scrollIntoView({ block: 'center', behavior: 'smooth' });
    li.classList.remove('flash'); void li.offsetWidth; li.classList.add('flash');
    const ta = $('.reply-form textarea', li); if (ta) setTimeout(() => ta.focus({ preventScroll: true }), 500);
  }
  document.addEventListener('mousemove', (e) => {
    if (!painted.length && qpop.hidden) return;
    if (qpopRaf) return; qpopRaf = requestAnimationFrame(() => {
      qpopRaf = 0;
      if (qpop.contains(e.target)) { clearTimeout(qpopHideT); return; }
      const hit = quoteAt(e.clientX, e.clientY);
      body.classList.toggle('over-quote', !!hit);
      if (hit) { clearTimeout(qpopHideT); if (qpopFor !== hit.id) showQpop(hit); }
      else if (!qpop.hidden) { clearTimeout(qpopHideT); qpopHideT = setTimeout(hideQpop, qpopMoved ? 700 : 250); }
    });
  });
  document.addEventListener('click', (e) => {
    const open = e.target.closest('[data-open-thread]'); if (open) { goToThread(open.dataset.openThread); return; }
    if (qpop.contains(e.target)) return;
    if (!painted.length || !document.getSelection().isCollapsed || e.target.closest('a, button, input, textarea, label, .comments')) return;
    const hit = quoteAt(e.clientX, e.clientY); if (hit) { e.preventDefault(); e.stopPropagation(); goToThread(hit.id); }
  }, true); // capture: the panes' own click handlers select the node and stop there
  document.addEventListener('scroll', () => hideQpop(), true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideQpop(); });
`
