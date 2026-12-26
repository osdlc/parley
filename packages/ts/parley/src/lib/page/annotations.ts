/** Comments on selected words: the button that starts one, the painted quotes, and the click that opens their thread. */

import { ctl } from './icons.ts'

/** The button that shows beside selected words. */
export const ANNO_HTML = `<div id="anno" class="anno" hidden><button type="button" id="anno-start" title="Comment on these words (c)">${ctl('comment', 'Comment')}</button></div>`

/** Painted quotes and the button. */
export const ANNO_CSS = `\
/* Inline annotations on selected text */
::highlight(parley-anno) { background: color-mix(in srgb, var(--warn) 26%, transparent); text-decoration: underline wavy var(--warn); }
::highlight(parley-anno-hot) { background: color-mix(in srgb, var(--warn) 52%, transparent); }
.anno { position: fixed; z-index: 46; background: var(--pane); border: 1px solid var(--line-strong); border-radius: 999px; box-shadow: var(--shadow); padding: 3px; font-size: 13px; }
#anno-start { display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px 5px 10px; border: 0; border-radius: 999px; background: var(--fg); color: var(--pane); font-weight: 600; cursor: pointer; }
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
    const m = moreOf(id), detail = pop && pop.id === id ? $('.more-body', pop.el) : m && $('.more-body', m);
    if (detail && !out.some((s) => s.root.contains(detail))) out.push({ root: detail });
    return out;
  }
  function textNodesOf(scope) {
    const out = []; const w = document.createTreeWalker(scope.root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest('textarea, .comments, .sources, .badge, script, .ln') || (scope.pred && !scope.pred(n))) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
    for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n);
    if (!pop || !pop.home || pop.el.contains(scope.root)) return out;
    // A detail shown in a callout still reads at its fold, so the words around a quote stay the same.
    const rest = out.filter((n) => !pop.el.contains(n));
    if (scope.root.contains(pop.home)) rest.splice(rest.findLastIndex((n) => pop.home.contains(n)) + 1, 0, ...pop.nodes.flatMap((root) => textNodesOf({ root })));
    return rest;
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
    // The words a new thread is on stay marked while it is written in the dock.
    if (composeOn && composeOn.selector.type === 'TextQuoteSelector') hotRanges.push(...resolveQuote(composeOn));
    CSS.highlights.set('parley-anno', new Highlight(...all));
    CSS.highlights.set('parley-anno-hot', new Highlight(...hotRanges));
  }
  // Where a selection lands: the innermost step under it, else the nearest node, else the block.
  function targetOf(range) {
    let el = range.commonAncestorContainer; if (el.nodeType !== 1) el = el.parentElement;
    if (!el || el.closest('#nav, textarea, input, .comments, .anno, .questions, .sources')) return null;
    const seg = el.closest('.seg[data-steps]'); if (seg) { const steps = seg.dataset.steps.split(' '); const id = steps[steps.length - 1]; return { id, scope: stepScope(seg.closest('pre'), id) }; }
    // Words in an item's detail are the item's, wherever the detail shows.
    const node = el.closest('[data-node], .more-body, .node-pop'); if (node && !node.dataset.node) { const id = pop && pop.el.contains(node) ? pop.id : (node.closest('.more') || node).dataset.more; return node.matches('.node-pop') || !id ? null : { id, scope: { root: node } }; }
    if (node) return { id: node.dataset.node, scope: { root: node } };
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
  // pendingSel: the selected words, while the button shows. The form keeps its own copy (composeOn).
  const anno = $('#anno'); let pendingSel = null;
  function hideAnno() { anno.hidden = true; pendingSel = null; }
  document.addEventListener('selectionchange', () => {
    const s = document.getSelection();
    if (!s || s.isCollapsed || !s.rangeCount) { if (pendingSel) hideAnno(); return; }
    const range = s.getRangeAt(0); const text = range.toString().trim(); if (!text) { hideAnno(); return; }
    const target = targetOf(range); if (!target) { hideAnno(); return; }
    const sel = selectorFor(range, target.scope, target.id); if (!sel) { hideAnno(); return; }
    pendingSel = { node: target.id, selector: sel };
    // WebKit measures words in a drawing at the drawing's top (their left and width are right), so
    // a box above or below the element holding the words takes that element's height, and an empty
    // box takes the element's box.
    let r = range.getBoundingClientRect(); anno.hidden = false;
    let at = range.commonAncestorContainer; if (at.nodeType !== 1) at = at.parentElement;
    const box = at.getBoundingClientRect();
    if (!r.width || !r.height) r = box;
    else if (r.bottom < box.top || r.top > box.bottom) r = { left: r.left, width: r.width, top: box.top, bottom: box.bottom };
    const w = anno.offsetWidth || 110, h = anno.offsetHeight;
    anno.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    // Above the words, or below them when above would put it under the top chrome: the islands, or the bar in Bars.
    const clear = Math.max(islandBtn.getBoundingClientRect().bottom, $('.bar').getBoundingClientRect().bottom) + 8;
    anno.style.top = (r.top - h - 8 >= clear ? r.top - h - 8 : Math.max(clear, r.bottom + 8)) + 'px';
  });
  $('#anno-start').addEventListener('mousedown', (e) => e.preventDefault());
  /** The button and c: a new thread on the selected words. */
  function commentOnWords() { const on = pendingSel; if (!on) return; hideAnno(); openForm(DATA.sectionOf[on.node] || '', on, '“' + on.selector.exact + '”'); }
  $('#anno-start').addEventListener('click', commentOnWords);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !anno.hidden) hideAnno();
    // c: the keyboard way to comment on the selected words.
    if (e.key === 'c' && !e.metaKey && !e.ctrlKey && !e.altKey && pendingSel && !isTyping(e) && !overlayOpen()) { e.preventDefault(); commentOnWords(); }
  });
  document.addEventListener('mouseover', (e) => { const li = e.target.closest('li[data-comment]'); if (li) paintQuotes(li.dataset.comment); });
  document.addEventListener('mouseout', (e) => { const li = e.target.closest('li[data-comment]'); if (li) paintQuotes(); });
`

/** Quoted words: a pointer over them marks them, and a click opens their thread. */
export const QUOTED_WORDS_JS = `\
  // ---- quoted words: a click opens the thread on them, and again the next thread on the same words
  function quotesAt(x, y) {
    const on = (b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
    return painted.filter((p) => p.ranges.some((r) => [...r.getClientRects()].some(on))).map((p) => p.id);
  }
  /** Open a thread wherever it lives: the Threads tab, the whole document's conversation or the open file. */
  function goToThread(id, focus = true) {
    const c = answers.comments.find((x) => x.id === id); if (!c) return;
    if (c.node.startsWith('f:')) { flashThread(id); return; }
    select(c.node, { from: 'left' });
    if (openThread(id, focus)) return;
    const li = $('li[data-comment="' + CSS.escape(id) + '"]'); if (!li) return;
    reveal(li); li.scrollIntoView({ block: 'center' });
    li.classList.remove('flash'); void li.offsetWidth; li.classList.add('flash');
    if (focus) focusBack($('#tab-doc'));
  }
  let hoverRaf = 0, hoverOn = null;
  document.addEventListener('mousemove', (e) => {
    if ((!painted.length && !hoverOn) || hoverRaf) return;
    hoverRaf = requestAnimationFrame(() => {
      hoverRaf = 0; const id = e.target.closest && e.target.closest('#left, #viewer-doc') ? quotesAt(e.clientX, e.clientY)[0] || null : null;
      if (id === hoverOn) return;
      hoverOn = id; body.classList.toggle('over-quote', !!id); paintQuotes(id);
    });
  });
  document.addEventListener('click', (e) => {
    if (!painted.length || !document.getSelection().isCollapsed || e.target.closest('a, button, input, textarea, label, .comments')) return;
    const ids = quotesAt(e.clientX, e.clientY); if (!ids.length) return;
    e.preventDefault(); e.stopPropagation(); goToThread(ids[(ids.indexOf(right.dataset.thread) + 1) % ids.length]);
  }, true); // capture: the panes' own click handlers select the node and stop there
`
