/**
 * The callout: the detail of one part of a drawing (a diagram's step, a badge in code, a metric, a
 * lane, a figure's region), opened under that part. It holds the part's own detail, moved from its
 * fold and put back when it closes, so the words are on the page once and a comment on them keeps
 * its place. The fold itself stays under the drawing as a numbered index, and holds the detail in
 * print and with no script.
 */
import { closeBtn, ctl } from './icons.ts'

export const CALLOUT_CSS = `\
/* The folds under a drawing whose parts open a callout: a numbered index. The script marks them, so with none they stay folds. */
@media screen {
  .mores:has(> .at-node) { display: flex; flex-wrap: wrap; gap: 6px; }
  .mores:has(> .at-node) > .more { flex: 0 1 auto; min-width: 0; max-width: 100%; }
  .mores:has(> .at-node) > :is(.more:not(.at-node), .at-node[open]) { flex: 1 0 100%; }
  .at-node:not([open]) { border-radius: 999px; }
  .at-node:not([open]) > summary { padding: 3px 10px 3px 6px; font-size: 12px; border-radius: 999px; }
  .at-node:not([open]) > summary::before, .at-node:not([open]) .more-s { display: none; }
  .at-node .more-t { max-width: none; flex: 0 1 auto; }
  #left .at-node.on { border-color: var(--accent); background: var(--sel-bg); }
  .at-node.on .more-n { background: var(--accent-fill); color: #fff; }
  /* The lanes are in the legend over the drawing already. */
  .at-node:not([open], :has(.more-n)) { display: none; }
}
.block:has(.node-pop) { position: relative; }
.node-pop { position: absolute; z-index: 4; width: min(27.5rem, 100%); border-radius: 12px; background: var(--pane); color: var(--fg); box-shadow: var(--shadow), 0 0 0 1px var(--accent); font-size: 13px; text-align: left; cursor: auto; }
.node-pop::before { content: ''; position: absolute; top: -7px; left: var(--tip); width: 12px; height: 12px; margin-left: -6px; background: inherit; border: solid var(--accent); border-width: 1px 0 0 1px; transform: rotate(45deg); }
.node-pop.above::before { top: auto; bottom: -7px; transform: rotate(225deg); }
.pop-head { display: flex; align-items: center; gap: 8px; padding: 8px 8px 6px 14px; }
.pop-head > b { flex: 1; min-width: 0; font-size: 14px; overflow-wrap: anywhere; }
.pop-head .more-n { background: var(--accent-fill); color: #fff; }
.node-pop > .more-body { padding: 2px 14px 10px; max-height: min(46vh, 22rem); overflow: auto; font-size: 13px; }
.node-pop > .more-body:empty { display: none; }
/* A region's detail stands for the region too, and its box in the figure has the mark. */
#left .node-pop > .more-body[data-node].on { outline: 0; background: none; }
.pop-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px 8px 14px; border-top: 1px solid var(--line); font-size: 12px; color: var(--muted); }
@media (max-width: 760px) { .node-pop { width: 100%; } }
@media print { .node-pop { display: none; } }
`

/** `openMore` (DETAIL_JS), Show in page (MARKS_JS) and the expanded figure (LIGHTBOX_JS) open it; `drawMarks` and `zShow` keep it at its part. */
export const CALLOUT_JS = /* @__PURE__ */ (() => `\
  // ---- the callout: a part's detail, under the part. pop: {id, at, el, home, nodes}; nodes are the detail, home where they go back.
  let pop = null;
  const POP_PARTS = 'svg *, .rg, button, .chip';
  /** The parts that stand for id in the reading, or in the open figure, and can hold a callout. */
  function popParts(id, page) {
    const a = page || lightbox.hidden ? '#left [data-node="' : '#lightbox [data-select="', m = moreOf(id);
    return $$(a + CSS.escape(id) + '"]').filter((e) => e.matches(POP_PARTS) && !e.closest('.more, .node-pop') && (e.matches('.rg') || (m && m.parentElement.matches('.mores'))));
  }
  /** The part on screen that id's callout opens under: its own, else its section's. Null when its detail opens as a fold. */
  function popAt(id) { for (const x of [id, DATA.sectionOf[id]]) { const at = x && popParts(x).find((e) => e.getClientRects().length); if (at) return at; } return null; }
  /** Mark the folds whose detail opens in a callout, and say on each part that something opens there. */
  function initPops() {
    $$('#left .mores > .more').forEach((d) => { const ps = popParts(d.dataset.more, true); d.classList.toggle('at-node', ps.length > 0); ps.forEach((e) => e.setAttribute('aria-expanded', 'false')); });
    $$('#left .rg').forEach((e) => e.setAttribute('aria-expanded', 'false'));
  }
  function openPop(at) {
    const id = at.dataset.node || at.dataset.select; if (pop && pop.at === at) return;
    const had = pop && pop.el.contains(document.activeElement), rg = at.matches('.rg'), m = moreOf(id), sec = DATA.sectionOf[id] || id;
    closePop(true);
    const n = rg ? at.dataset.n : ($('.more-n', m) || {}).textContent, title = rg ? at.dataset.title : $('.more-t', m).textContent;
    const el = document.createElement('section'); el.className = 'node-pop'; el.id = 'callout'; el.tabIndex = -1; el.setAttribute('aria-label', (n ? n + '. ' : '') + title);
    el.innerHTML = '<div class="pop-head">' + (n ? '<span class="more-n">' + esc(n) + '</span>' : '') + '<b>' + esc(title) + '</b>${closeBtn('data-pop-close')}</div><div class="pop-foot"><span class="pop-n"></span><button type="button" class="quiet" data-comment-on="' + esc(sec) + '" title="Comment on this item (c)">${ctl('comment', 'Comment')}</button></div>';
    // A region's detail is its row in the figure's own detail; the row keeps its title.
    const home = rg ? m && $('.rg-table tr[data-node="' + CSS.escape(id) + '"] td', m) : m, nodes = home ? (rg ? [...home.children].slice(1) : [$('.more-body', m)]) : [];
    let box = nodes[0]; if (rg) { box = document.createElement('div'); box.className = 'more-body'; box.dataset.node = id; box.append(...nodes); }
    $('.pop-head', el).after(box);
    // After the drawing, so Tab and a screen reader reach it next.
    if (lightbox.hidden) (at.closest('.diagram-bleed') || at.closest('.block > *')).after(el); else lightbox.append(el);
    at.setAttribute('aria-expanded', 'true'); at.setAttribute('aria-controls', 'callout');
    pop = { id, at, el, home, nodes }; popCounts(); placePop(); paintQuotes(); marksSoon();
    if (had) enterPop();
  }
  /** Close it; the focus it held goes to its part, unless another callout takes its place. True when one was open. */
  function closePop(next) {
    if (!pop) return false;
    const { at, el, home, nodes } = pop, had = el.contains(document.activeElement); pop = null;
    if (home) home.append(...nodes);
    el.remove(); at.setAttribute('aria-expanded', 'false'); at.removeAttribute('aria-controls');
    if (had && !next) at.focus({ preventScroll: true });
    paintQuotes(); marksSoon(); return true;
  }
  /** Run a change that replaces or covers the parts, with no callout open; one that was open opens again after it. */
  function popAside(change) {
    const id = pop && pop.id, had = pop && pop.el.contains(document.activeElement); closePop(true);
    const out = change(), at = id && popAt(id);
    if (at) { openPop(at); if (had) enterPop(); } else closePop();
    return out;
  }
  function enterPop() { if (pop) pop.el.focus({ preventScroll: true }); }
  function popCounts() {
    if (!pop) return;
    const on = (x) => x === pop.id || DATA.sectionOf[x] === pop.id;
    const q = DATA.questions.filter((x) => on(x.about) || on(DATA.qAt[x.id])).length;
    $('.pop-n', pop.el).textContent = plural(answers.comments.filter((c) => on(c.node)).length, 'thread') + (q ? ' · ' + plural(q, 'question') : '');
  }
  /** Under its part, centred on it and inside the drawing. In the expanded figure, which does not scroll, over the part when there is no room under it. */
  function placePop() {
    if (!pop) return;
    const { at, el } = pop; if (!at.isConnected || !at.getClientRects().length) { closePop(); return; }
    const r = at.getBoundingClientRect(), box = el.offsetParent.getBoundingClientRect(), big = lightbox.contains(el);
    const v = (big ? $('.lb-stage', lightbox) || lbBody : (!phoneMq.matches && at.closest('.diagram-bleed')) || el.offsetParent).getBoundingClientRect();
    // On a zoomed canvas the plane is scaled: s turns screen pixels into the block's own.
    el.style.maxWidth = big ? v.width - 8 + 'px' : ''; const s = (el.offsetWidth && el.getBoundingClientRect().width / el.offsetWidth) || 1, w = el.offsetWidth * s, h = el.offsetHeight * s;
    const mid = Math.max(v.left, Math.min(v.right, (r.left + r.right) / 2)), x = Math.max(v.left, Math.min(v.right - w, mid - w / 2));
    const above = big && r.bottom + 10 + h > v.bottom && r.top - 10 - h >= v.top;
    const y = above ? r.top - 10 - h : big ? Math.max(v.top + 4, Math.min(v.bottom - h - 4, r.bottom + 10)) : r.bottom + 10 * s;
    el.classList.toggle('above', above); el.style.left = (x - box.left) / s + 'px'; el.style.top = (y - box.top) / s + 'px';
    el.style.setProperty('--tip', Math.max(16, Math.min(w / s - 16, (mid - x) / s)) + 'px');
  }
  /** Scroll the reading so the part and its callout show together, or the part at the top when they are taller. near: only when one of them is out of view. On a canvas, pan and zoom to them. */
  function showPop(near) {
    if (!pop || !lightbox.hidden) return;
    if (cvOn()) { if (!near || !cvSeen(pop.at, pop.el)) cvShow(pop.at, pop.el); return; }
    const cs = getComputedStyle(left), lr = left.getBoundingClientRect(), top = lr.top + (parseFloat(cs.scrollPaddingTop) || 0) + 8, end = lr.bottom - (parseFloat(cs.scrollPaddingBottom) || 0) - 8;
    const a = pop.at.getBoundingClientRect().top - 8, b = pop.el.getBoundingClientRect().bottom, room = end - top;
    if (near && a >= top && b <= end) return;
    left.scrollBy({ top: a - top - Math.max(0, (room - (b - a)) / 2), behavior: glide() });
  }
  addEventListener('resize', placePop);
  // A drawing that scrolls sideways moves the part under its callout.
  document.addEventListener('scroll', (e) => { if (pop && e.target !== left && e.target !== document && e.target.contains(pop.at)) placePop(); }, true);
  document.addEventListener('click', (e) => { if (e.target.closest('[data-pop-close]')) { e.stopPropagation(); closePop(); } }, true);

`)()
