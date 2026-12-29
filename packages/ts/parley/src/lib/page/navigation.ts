/** Navigation: the contents tree, the panes, their fold-outs and tabs, selection and the item keys. */
import { FOLD_JS } from './corner.ts'
import type { Section } from '../doc.ts'
import { escapeHtml } from '../doc.ts'
import { PANELS_JS, SITS_JS } from './panels.ts'
import { PREFS } from './preferences.ts'

/** Each column's narrowest, widest and first width, in pixels. */
const PANE_WIDTHS = { nav: [180, 480, 260], right: [300, 760, 400] }

/**
 * The contents tree. A heading block starts a section that holds the blocks after it until a
 * heading at its level or above, so sections nest and fold. A block with several items is a
 * folding row with its items under it, grouped again by each item's `group`; a block whose one
 * item has the block's own title is a single row, so no title shows twice. Every row has room for
 * its open questions and threads, counted over everything under it (`renderTree`).
 */
export function renderNav(sections: Section[]): string {
  const blocks: Section[][] = []
  for (const sec of sections) {
    const last = blocks[blocks.length - 1]
    if (last && !sec.level && (last[0]!.blockId ?? last[0]!.block) === (sec.blockId ?? sec.block))
      last.push(sec)
    else blocks.push([sec])
  }
  const root: string[] = []
  const open: { level: number; head: Section; kids: string[] }[] = []
  const into = () => (open.length ? open[open.length - 1]!.kids : root)
  const close = (level: number) => {
    while (open.length && open[open.length - 1]!.level >= level) {
      const { head, kids } = open.pop()!
      into().push(
        kids.length
          ? `<div class="nav-group nav-sec"><div class="nav-row"><button type="button" class="nav-fold" aria-expanded="true" aria-label="${escapeHtml(head.title)}: items"></button>${navItem(head)}</div><div class="nav-kids">${kids.join('')}</div></div>`
          : navItem(head),
      )
    }
  }
  for (const g of blocks) {
    const head = g[0]!
    if (head.level) {
      close(head.level)
      open.push({ level: head.level, head, kids: [] })
    } else if (g.length === 1 && (!head.block || head.block === head.title))
      into().push(navItem(head))
    else into().push(foldRow(head.block ?? '', byGroup(g)))
  }
  close(0)
  return root.join('')
}

/** A folding row over `kids`. */
const foldRow = (label: string, kids: string) =>
  `<div class="nav-group"><button type="button" class="nav-block" aria-expanded="true"><span class="nav-title">${escapeHtml(label)}</span>${TALLY}</button><div class="nav-kids">${kids}</div></div>`

/** A block's items, each run with the same `group` under a folding row of its own. */
function byGroup(items: Section[]): string {
  const out: string[] = []
  for (let i = 0; i < items.length;) {
    const group = items[i]!.group
    let j = i + 1
    while (j < items.length && items[j]!.group === group) j++
    const run = items.slice(i, j).map(navItem).join('')
    out.push(group ? foldRow(group, run) : run)
    i = j
  }
  return out.join('')
}

/** Unanswered questions, then threads; `renderTree` fills them. */
const TALLY = `<span class="nav-q" hidden></span><span class="nav-c" hidden></span>`

function navItem(s: Section): string {
  const i = escapeHtml(s.id)
  return `<a class="nav-item${s.level ? ` nav-head lvl-${s.level}` : ''}" href="#${i}" data-node="${i}">${s.n != null ? `<span class="nav-n">${s.n}</span>` : ''}<span class="nav-title">${escapeHtml(s.title)}</span>${TALLY}</a>`
}

/**
 * Runs before the first paint. It sets the style, theme, text size and density this browser
 * keeps, the canvas when the document or the reader's Layout asks for one (not on a phone), and
 * the pane widths it saved; the storage may hold anything, so an unknown choice is left
 * out and a width is held to its limits. Then it puts each panel where it sits (`SITS_JS`), so the
 * page does not jump when the script starts.
 */
export const PANES_BOOT_JS = /* @__PURE__ */ (() =>
  `self.parleySits=(()=>{const root=document.documentElement,g=(k)=>{try{return localStorage.getItem('parley:'+k)}catch{return null}},stored=(k)=>g('pane:'+k);const store=(k,v)=>{try{localStorage.setItem('parley:pane:'+k,v)}catch{}};for(const[k,o]of${JSON.stringify(PREFS.map((p) => [p.pref, p.choices.filter((c) => c !== p.fallback)]))}){const v=g(k);if(o.includes(v))root.dataset[k]=v}for(const[k,[lo,hi]]of Object.entries(${JSON.stringify(PANE_WIDTHS)})){const w=Math.round(stored(k+':w'));if(w)root.style.setProperty('--'+k+'-w',Math.min(hi,Math.max(lo,w))+'px')}const b=document.body,l=g('layout:'+b.dataset.doc);if((l==='canvas'||(l!=='linear'&&b.dataset.layout==='canvas'))&&!matchMedia('(max-width: 760px)').matches)b.classList.add('canvas')
${SITS_JS}
})();for(const k of['nav','right']){parleySits.sitClasses(k);document.body.classList.toggle(k+'-open',parleySits.startsOpen(k))}`)()

/**
 * The panes: open and close, float or sit as columns, resize, and the conversation tabs. This and
 * the other parts that interpolate are marked pure, as `VIEWER_CSS` says.
 */
export const DOCKS_JS = /* @__PURE__ */ (() => `\
  // ---- panes: the contents (nav) and the conversation (right) open and close. Pinned, one is a
  // column (Bars) or a card the reading moves over for (Islands), and this browser remembers whether
  // it is open. Else it is a card over the reading that closes by itself. Up to 760 px one shows at a time.
  const body = document.body, root = document.documentElement;
  // What this browser keeps of the panes, and where each sits (SITS_JS), as the script before the first paint has them.
  const { store, stored, narrowMq, phoneMq, roomMq, picked, modeOf, loose, floats, aside, beside, startsOpen, sitClasses } = parleySits;
  const isOpen = (k) => body.classList.contains(k + '-open');
  let tab = 'threads';
  function syncToggles() { $$('[data-toggle]').forEach((b) => b.setAttribute('aria-expanded', String(isOpen(b.dataset.toggle)))); }
  const PANES = { nav: { el: $('#nav-pane'), btn: $('#thumb') }, right: { el: $('#conv'), btn: $('#talk') } };
  /**
   * Open or close a pane. remember: the reader did it, so a column keeps it for next time. A pane
   * that closes with the focus in it gives the focus back: to where the keyboard opened it from,
   * else to its button.
   */
  function openPane(k, on, remember) {
    const p = PANES[k], o = k === 'nav' ? 'right' : 'nav', had = !on && p.el.contains(document.activeElement);
    // Where the reading is before the pane moves it: the how-to card keeps it there (renderIntro).
    const at = k === 'right' && primed && $('.left-inner', left).getBoundingClientRect().top;
    body.classList.remove('still');
    body.classList.toggle(k + '-open', on);
    // A phone has room for one pane. So has a canvas the two would leave too narrow: a pinned
    // panel the other crowds out (p.back) comes back when that one closes, and nothing is stored.
    if (on && phoneMq.matches) openPane(o, false);
    else if (on && isOpen(o) && cvCrowded()) { openPane(o, false); if (!loose(o)) p.back = o; }
    if (remember && beside(k)) store(k, on ? '1' : '0');
    if (!on) { const back = p.back; p.back = null; if (back && !isOpen(back) && !loose(back) && cvOn()) openPane(back, true); }
    syncToggles(); marksSoon();
    // The how-to card goes into the conversation as it opens, and back over the reading as it closes.
    if (k === 'right' && primed) renderIntro(at);
    // Not back into the other pane, or onto its button, once it is closed and loose: a fold's button opens it on focus.
    if (had) focusBack(p.from && !isOpen(o) && loose(o) && (PANES[o].el.contains(p.from) || p.from === PANES[o].btn) ? null : p.from, p.btn);
    if (!on) { p.from = null; if (k === 'right') body.classList.remove('peek'); }
  }
  /** Move the focus into a floating pane the keyboard opened: it comes after the whole reading. */
  function enterPane(k) {
    const p = PANES[k], from = document.activeElement; if (!p.el.contains(from)) p.from = from;
    const to = k === 'nav' ? $$('.nav-item.on, .nav-item, .nav-block', p.el).filter((x) => x.getClientRects().length).sort((a, b) => b.matches('.on') - a.matches('.on'))[0] : $('[data-tab][aria-selected="true"]', p.el);
    if (to) to.focus({ preventScroll: true });
  }
  /** Give the focus back as closing does, and leave the pane open. */
  function leavePane(k) { const p = PANES[k]; if (p.el.contains(document.activeElement)) { focusBack(p.from, p.btn); p.from = null; } }
  function openRight(on) { openPane('right', on); }
  /** The pane has the focus in a text field, or a form with text in it: the reader is writing there. */
  function writing(el) {
    const a = document.activeElement;
    return (el.contains(a) && a.matches('textarea, input:not([type=radio], [type=checkbox])')) || $$('form textarea', el).some((t) => t.value.trim() && t.getClientRects().length);
  }
  /**
   * The style, the width or a mode changed. A pane that sits another way now starts as that way
   * does; an open conversation stays when it becomes a column, and an open pane stays while the
   * reader writes in it.
   */
  function placePanes() {
    for (const k of ['nav', 'right']) {
      sitClasses(k); const p = PANES[k], sits = [floats(k), loose(k)].join(), was = p.sits; p.sits = sits;
      // A panel crowded out under the old places has no claim under the new ones.
      if (was !== sits && was) { PANES.nav.back = PANES.right.back = null; openPane(k, startsOpen(k) || (isOpen(k) && ((k === 'right' && !floats(k)) || writing(p.el)))); }
    }
  }
  placePanes();
  for (const q of [narrowMq, roomMq, phoneMq]) q.addEventListener('change', placePanes);
  // Down to a phone's width with both floating panes open: the contents close, as one shows at a time.
  phoneMq.addEventListener('change', () => { if (phoneMq.matches && isOpen('right')) navFold.close(); });
  syncToggles();
  /** The reader has picked a tab since the page opened. */
  let tabPicked = false;
  /** Show a tab. remember: the reader picked it, so this browser opens on it next time. */
  function setTab(t, remember) {
    tab = t; if (remember) { tabPicked = true; store('tab', t); }
    $$('[data-tab]').forEach((b) => { const on = b.dataset.tab === t; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; $('#' + b.getAttribute('aria-controls')).hidden = !on; });
    if (primed) renderIntro();
  }
  try { const t = stored('tab'); if (t && $('#tab-' + t)) setTab(t); } catch {}
  /** Open the conversation on the tab that holds el. */
  function reveal(el) { const p = el.closest('.panel'); if (p) { setTab(p.id.slice(6)); openRight(true); } }
  /** A tab's count, beside its name; the threads' also on the conversation button. The word after a number ("5 open") is apart, so a narrow column can leave it to a screen reader. */
  function tabCount(t, text) {
    text = text ? String(text) : ''; const n = $('#n-' + t), m = /^(\\d+)( .+)$/.exec(text);
    if (n) { n.textContent = m ? m[1] : text; if (m) { const w = document.createElement('span'); w.className = 'tab-n-w'; w.textContent = m[2]; n.append(w); } }
    if (t === 'threads') $('#talk-n').textContent = text;
    $('[data-n="' + t + '"]').textContent = parseInt(text) || '';
  }
  const tablist = $('.tabs');
  tablist.addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (!b) return; if (b.dataset.tab === tab && tab === 'threads') closeThread(); setTab(b.dataset.tab, true); });
  tablist.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!step) return;
    e.preventDefault(); const bs = $$('[data-tab]', tablist); const b = bs[(bs.indexOf(e.target) + step + bs.length) % bs.length];
    setTab(b.dataset.tab, true); b.focus();
  });
${FOLD_JS}  /** Give the focus back to el; hidden, to the button that shows it: a fold-out's or Settings'. Else to other, else to the conversation's button. */
  function focusBack(el, other) {
    const there = (x) => x && x !== body && x.isConnected && x.getClientRects().length > 0;
    if (el && !there(el) && el.closest('#settings')) el = settingsBtn;
    const fold = el && folds.find((f) => f !== rightFold && f.has(el));
    const to = [el, fold && fold.btn, other, el && el.closest('#conv') && PANES.right.btn].find(there);
    if (to) to.focus({ preventScroll: true });
  }
  // A panel that closes by itself: from its button or its rail. Only Hover opens under the pointer.
  const paneFold = (k) => foldOut([PANES[k].btn, PANES[k].el, $('[data-rail="' + k + '"]')], PANES[k].btn, () => loose(k) && isOpen(k), (on) => openPane(k, on), () => loose(k) && modeOf(k) !== 'rail', true);
  const navFold = paneFold('nav'), rightFold = paneFold('right');
  $('#nav-pane [data-fold-close]').addEventListener('click', () => openPane('nav', false, true));
  /** The thumb, the conversation button, [ and ]. byKey: the focus follows into a floating pane. */
  function togglePane(k, byKey) {
    if (loose(k)) (k === 'nav' ? navFold : rightFold).toggle(); else openPane(k, !isOpen(k), true);
    if (byKey && floats(k) && isOpen(k)) enterPane(k);
  }
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-toggle]');
    // A click with no detail came from the keyboard or a screen reader.
    if (t) { togglePane(t.dataset.toggle, !e.detail); return; }
    if (e.target.closest('[data-conv-close]')) openPane('right', false, true);
  });
  // [ and ] open and close the contents and the conversation.
  document.addEventListener('keydown', (e) => {
    if ((e.key !== '[' && e.key !== ']') || e.metaKey || e.ctrlKey || e.altKey || isTyping(e) || sheetOpen() || body.classList.contains('viewing')) return;
    e.preventDefault(); togglePane(e.key === '[' ? 'nav' : 'right', true);
  });
${PANELS_JS}  // ---- resizing: as columns, drag a gutter, or focus it and use the arrow keys. Each width is kept per browser.
  const WIDTHS = ${JSON.stringify(PANE_WIDTHS)};
  /** A column's width on screen, which is under its stored one when the reading needs the room. */
  function paneWidth(k) { return Math.round(PANES[k].el.getBoundingClientRect().width) || WIDTHS[k][2]; }
  function widthShown(k) {
    const w = paneWidth(k); $('[data-gutter="' + k + '"]').setAttribute('aria-valuenow', String(w));
    if (k === 'right') document.documentElement.style.setProperty('--right-is', w + 'px');
  }
  // The window, a gutter or the other column can each change a column's width.
  const widthRo = new ResizeObserver(() => { widthShown('nav'); widthShown('right'); });
  function setWidth(k, w) {
    w = Math.round(Math.max(WIDTHS[k][0], Math.min(WIDTHS[k][1], w)));
    document.documentElement.style.setProperty('--' + k + '-w', w + 'px');
    widthShown(k);
    return w;
  }
  for (const g of $$('[data-gutter]')) {
    const k = g.dataset.gutter; const dir = k === 'nav' ? 1 : -1;
    g.setAttribute('aria-valuemin', String(WIDTHS[k][0])); g.setAttribute('aria-valuemax', String(WIDTHS[k][1])); widthShown(k); widthRo.observe(PANES[k].el);
    g.addEventListener('pointerdown', (e) => {
      e.preventDefault(); g.setPointerCapture(e.pointerId); body.classList.add('resizing');
      const x0 = e.clientX, w0 = paneWidth(k); let w = w0;
      const move = (m) => { w = setWidth(k, w0 + dir * (m.clientX - x0)); };
      const up = () => { g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up); body.classList.remove('resizing'); store(k + ':w', String(w)); };
      g.addEventListener('pointermove', move); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
    });
    g.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 16, ArrowLeft: -16 }[e.key]; if (!step) return;
      e.preventDefault(); store(k + ':w', String(setWidth(k, paneWidth(k) + dir * step)));
    });
  }
  // ---- the contents tree: a section or a block folds its items away
  const fold = (t, on) => t.setAttribute('aria-expanded', String(on));
  document.addEventListener('click', (e) => {
    const h = e.target.closest('#nav .nav-block, #nav .nav-fold'); if (!h) return;
    fold(h, h.getAttribute('aria-expanded') === 'false');
  });
  /** The group a row heads (a block's row, or a section's title), else null. */
  const headed = (row) => (row.matches('.nav-block') || row.parentElement.matches('.nav-row') ? row.closest('.nav-group') : null);
  const foldOf = (g) => $(':scope > .nav-block, :scope > .nav-row > .nav-fold', g);
  const rowOf = (g) => $(':scope > .nav-block, :scope > .nav-row > .nav-item', g);
  /** Unfold every group above el, so it can be seen. */
  function unfoldTo(el) { for (let g = (headed(el) || el).parentElement.closest('.nav-group'); g; g = g.parentElement.closest('.nav-group')) fold(foldOf(g), true); }
  // Up and Down move between visible rows, Home and End to the ends; Right unfolds a group or
  // enters it, Left folds it or goes to the group above. Enter follows the row as a click does.
  $('#nav').addEventListener('keydown', (e) => {
    if (e.altKey || e.metaKey || e.ctrlKey || !['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const row = e.target.matches('.nav-fold') ? e.target.nextElementSibling : e.target;
    if (!row || !row.matches('.nav-item, .nav-block')) return;
    e.preventDefault();
    const rows = $$('#nav .nav-item, #nav .nav-block').filter((r) => r.getClientRects().length);
    const i = rows.indexOf(row); const g = headed(row);
    const go = (r) => { if (r) r.focus(); };
    if (e.key === 'ArrowDown') go(rows[i + 1]);
    else if (e.key === 'ArrowUp') go(rows[i - 1]);
    else if (e.key === 'Home') go(rows[0]);
    else if (e.key === 'End') go(rows[rows.length - 1]);
    else if (e.key === 'ArrowRight') { if (!g) return; const f = foldOf(g); if (f.getAttribute('aria-expanded') === 'false') fold(f, true); else go(rows[i + 1]); }
    else { const f = g && foldOf(g); if (f && f.getAttribute('aria-expanded') !== 'false') fold(f, false); else { const up = (g || row).parentElement.closest('.nav-group'); if (up) go(rowOf(up)); } }
  });
  // ---- the counts on each row of the tree: unanswered questions and threads, over everything under it
  // The count is an image named in words, so a row reads "… 2 unanswered questions", not "… 2".
  function tally(el, n, one) { if (!el) return; el.hidden = !n; el.textContent = String(n); el.title = plural(n, one); el.setAttribute('role', 'img'); el.setAttribute('aria-label', el.title); }
  // Answers and questions redraw many times in one task; the tree counts once after them.
  let treeDue = false;
  function renderTree() { if (!treeDue) { treeDue = true; queueMicrotask(drawTree); } }
  function drawTree() {
    treeDue = false;
    const c = dict(), q = dict(), qh = dict(), qb = dict();
    answers.comments.forEach((x) => { const s = DATA.sectionOf[x.node] || x.node; c[s] = (c[s] || 0) + 1; });
    DATA.questions.forEach((x) => { const s = DATA.qAt[x.id]; if (s && !isAnswered(x.id)) { q[s] = (q[s] || 0) + 1; if (x.priority === 'high') qh[s] = (qh[s] || 0) + 1; if (x.priority === 'blocking') qb[s] = (qb[s] || 0) + 1; } });
    $$('#nav .nav-item, #nav .nav-block').forEach((row) => {
      const g = headed(row); const ids = g ? $$('.nav-item[data-node]', g).map((n) => n.dataset.node) : [row.dataset.node];
      const sum = (m) => ids.reduce((n, id) => n + (m[id] || 0), 0);
      const nq = $(':scope > .nav-q', row); tally(nq, sum(q), 'unanswered question');
      if (nq) { const b = sum(qb), h = sum(qh); nq.classList.toggle('pri-high', b + h > 0); if (b) nq.title += ', ' + b + ' blocking'; if (h) nq.title += ', ' + h + ' high priority'; if (b + h) nq.setAttribute('aria-label', nq.title); }
      tally($(':scope > .nav-c', row), sum(c), 'thread');
    });
    const rail = $('[data-rail="nav"]'), all = (m) => Object.values(m).reduce((a, b) => a + b, 0);
    tally($('.nav-q', rail), all(q), 'unanswered question'); tally($('.nav-c', rail), all(c), 'thread');
    drawIsland(); marksSoon();
  }

`)()

/** Selection, hover, and the item keys (Tab, Enter, j / k / n / p / Esc). */
export const SELECTION_JS = `\
  // ---- selection: one node is current; it and its section light up, and its section heads the Threads tab
  // The expanded figure's copy keeps its steps as data-select, so it gets the same mark by that.
  function markLightbox() {
    const section = selected && DATA.sectionOf[selected];
    $$('#lightbox [data-select]').forEach((el) => el.classList.toggle('on', !!selected && (el.dataset.select === selected || (el.classList.contains('node') && el.dataset.select === section))));
  }
  /** What reveals a node's element: each takes the element and brings its enclosing fold or frame into view. */
  const revealers = [(el) => { for (let d; (d = el.closest('details:not(.more):not([open])')); ) d.open = true; }];
  const revealNode = (el) => revealers.forEach((r) => r(el));
  /** Taller than the part of the reading a scroll shows it in: a key then shows its top. */
  function tallerThanView(el) { const cs = getComputedStyle(left); return el.getBoundingClientRect().height > left.clientHeight - (parseFloat(cs.scrollPaddingTop) || 0) - (parseFloat(cs.scrollPaddingBottom) || 0); }
  /**
   * opts.from: where the selection came from ('left', 'nav', 'key' for j and k, 'right', or 'none'
   * to open no pane and scroll nothing). opts.show: show it in the page, as a contents row does.
   * opts.fold: false leaves the item's fold as it is (its own summary was clicked).
   */
  function select(id, opts = {}) {
    const before = selected && DATA.sectionOf[selected];
    selected = id;
    // On a narrow screen, or not pinned, the conversation would cover the reading, which holds the item's detail and is where a contents row or a key goes.
    if (id && opts.from !== 'right' && opts.from !== 'none' && opts.open !== false && !(['left', 'nav', 'key'].includes(opts.from) && (narrowMq.matches || loose('right')))) { setTab('threads'); openRight(true); }
    // A conversation open over the reading drops to the lower half, so the item a key goes to shows above it.
    if (id && opts.from === 'key') body.classList.toggle('peek', isOpen('right') && floats('right') && !aside('right') && !cvOn());
    // Another item was picked: the list, with that item first. A click inside the conversation leaves the thread open.
    if (opts.from !== 'right' && opts.from !== 'none') closeThread();
    const section = id && DATA.sectionOf[id];
    // A selected item inside a closed fold (a tree folder) or a hidden steps frame is brought into view.
    if (id) $$('#left [data-node="' + CSS.escape(id) + '"]').forEach(revealNode);
    openMore(id, opts.fold !== false);
    $$('[data-node]').forEach((el) => el.classList.toggle('on', el.dataset.node === id || (el.classList.contains('node') && el.dataset.node === section)));
    markLightbox();
    $$('.sql .seg').forEach((el) => {
      const steps = (el.dataset.steps || '').split(' ').filter(Boolean);
      el.classList.toggle('on', !!id && steps.includes(id));
      el.classList.toggle('inner', !!id && steps[steps.length - 1] === id);
      el.classList.remove('peek');
    });
    renderHere();
    if (!id || opts.from === 'none') return;
    // The selected section moves to the head of the Threads list.
    if (section !== before) right.scrollTop = 0;
    if (opts.show || opts.from === 'nav') showInPage('n', id);
    else if (opts.from !== 'left') { const target = placeEl(id); if (pop) showPop(true); else if (target && cvOn()) { if (!cvSeen(target)) cvShow(target); } else if (target) target.scrollIntoView({ block: opts.from === 'key' && tallerThanView(target) ? 'start' : 'nearest', behavior: glide() }); }
    else showPop(true);
    const navItem = $('#nav [data-node="' + CSS.escape(section) + '"]');
    if (navItem) { unfoldTo(navItem); navItem.scrollIntoView({ block: 'nearest' }); }
    try { history.replaceState(history.state, '', '#' + id); } catch {}
  }
  // ---- item keys: every item in the reading column takes Tab. One that is not a button or link,
  // and holds no button of its own, gets tabindex 0 (a diagram step also the button role); Enter
  // or Space selects it. j and k move the focus with the selection.
  // A diagram step's name starts with its visible number ("2. Load the order"), so speech input can say "click 2".
  function stepName(el) {
    const e = DATA.nav.find((x) => x.id === el.dataset.node); const title = DATA.nodeTitles[el.dataset.node] || el.textContent.trim();
    return e && e.n != null ? e.n + '. ' + title : title;
  }
  // A table row is one item: its cells have ids for comments, but a click on one, or Tab, goes to the row.
  const CELL = '.dt td, .dt-fields dd';
  function itemKeys() {
    $$('#left [data-node]').forEach((el) => {
      if (el.matches(CELL) || el.hasAttribute('tabindex') || el.matches('button, a[href]') || el.querySelector('.node-btn')) return;
      el.tabIndex = 0;
      // A step is a button. Any other item keeps its own role, so a row stays a row; one shared hint says Enter does something.
      // A lane in a drawing's legend is a button too.
      if (el instanceof SVGElement || el.matches('.chip')) { el.setAttribute('role', 'button'); el.setAttribute('aria-label', stepName(el)); }
      else el.setAttribute('aria-describedby', 'item-hint');
    });
  }
  itemKeys(); initPops();
  /** The control that stands for an item: itself, its own button, a button that selects it, else its Threads section. */
  function itemControl(id) {
    const q = CSS.escape(id);
    const el = $$('#left [data-node="' + q + '"]').map((x) => (x.tabIndex >= 0 ? x : $('.node-btn', x))).find((x) => x && x.getClientRects().length)
      || $$('#left [data-select="' + q + '"]').find((x) => x.tabIndex >= 0 && x.getClientRects().length);
    if (el) return el;
    const sec = $('#node-' + CSS.escape(DATA.sectionOf[id] || id));
    if (sec && !sec.hasAttribute('tabindex')) sec.tabIndex = -1;
    return sec;
  }
  function peek(id, on) {
    $$('.sql .seg').forEach((el) => {
      const steps = (el.dataset.steps || '').split(' ');
      if (steps.includes(id) && !el.classList.contains('on')) el.classList.toggle('peek', on);
    });
  }
  // A drag or a double click that leaves words selected picked the words, to copy or comment on, not the item under them.
  let downAt = [0, 0];
  document.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; }, true);
  const pickedWords = (e) => (e.detail > 1 || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4) && String(getSelection()).trim() !== '' && left.contains(getSelection().anchorNode);
  document.addEventListener('click', (e) => {
    if (e.target.closest('#viewer, button[type=submit], textarea, input, select, a:not([data-select]):not(.nav-item)')) return;
    // A fold's summary opens or closes it natively; the item is selected and its fold left alone.
    const sum = e.target.closest('#left .more > summary');
    // One in a drawing's index goes to its part, and the detail opens there.
    if (sum) { const at = sum.closest('.at-node'); if (at) e.preventDefault(); select(sum.parentElement.dataset.more, { from: 'left', fold: !!at, show: !!at }); if (at && !e.detail) enterPop(); return; }
    const sel = e.target.closest('[data-select]');
    // A step in the expanded figure is picked as in the reading: its callout holds the detail there.
    if (sel) { e.preventDefault(); select(sel.dataset.select, lightbox.hidden ? { show: true } : { from: 'left' }); return; }
    if (e.target.closest('.thread-on')) return;
    const at = e.target.closest('[data-node]'), node = at && at.matches(CELL) ? at.parentElement : at;
    if (!node || (node.closest('#left') && pickedWords(e))) return;
    // On a phone the contents cover the reading, so a row picked there closes them.
    if (node.closest('#nav')) { e.preventDefault(); if (phoneMq.matches) openPane('nav', false); }
    const from = node.closest('#right') ? 'right' : node.closest('#nav') ? 'nav' : 'left';
    select(node.dataset.node, { from });
    // A press from the keyboard goes on into the callout it opened.
    if (!e.detail && pop && pop.at === node) enterPop();
  });
  // Hovering a step on either side gives the SQL it explains a faint wash.
  const hoverable = (e) => e.target.closest('#left [data-node], #nav [data-node], #right .node[data-node]');
  document.addEventListener('mouseover', (e) => { const n = hoverable(e); if (n) peek(n.dataset.node, true); });
  document.addEventListener('mouseout', (e) => { const n = hoverable(e); if (n) peek(n.dataset.node, false); });
  // A link to an item goes there as a click in the reading does, and shows it.
  const LINKED = { from: 'left', show: true };
  window.addEventListener('hashchange', () => { const id = location.hash.slice(1); if (id && id !== selected && (DATA.sectionOf[id] || id === DATA.doc)) select(id, LINKED); });
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || body.classList.contains('viewing')) return;
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('#lightbox [data-select][tabindex]')) { e.preventDefault(); select(e.target.dataset.select, { from: 'left' }); enterPop(); return; }
    // j k n p move the page behind an expanded figure; Tab moves between its steps instead.
    const lb = body.classList.contains('lb-open');
    // A sheet over the page takes no single key; Esc in a question's words still leaves the question.
    if ((isTyping(e) && !(e.key === 'Escape' && e.target.closest('#qpane'))) || (sheetOpen() && e.key !== 'Escape')) return;
    if (!lb && (e.key === 'n' || e.key === 'p' || e.key === 'N' || e.key === 'P')) { e.preventDefault(); stepQuestion(e.key.toLowerCase() === 'n' ? 1 : -1, e.shiftKey); return; }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('#left [data-node][tabindex]')) { e.preventDefault(); select(e.target.dataset.node, { from: 'left' }); if (pop && pop.at === e.target) enterPop(); return; }
    // Esc takes one step at a time: the callout, the new-thread form, the open thread, the question, the item's fold, the selection, a conversation over the reading (a pinned one stays, and gives the focus back). What
    // lies over the page closes first: a sheet, the meter's legend, the button on selected words.
    if (e.key === 'Escape' && !overlayOpen() && anno.hidden && !$('#qbar-legend:not([hidden])') && !closePop() && !leaveForm() && !(right.getClientRects().length && closeThread()) && !leaveQuestion() && !closeMore()) { if (selected) select(null); else if (!beside('right')) openRight(false); else leavePane('right'); }
    if (!lb && (e.key === 'j' || e.key === 'k')) {
      const i = ORDER.indexOf(DATA.sectionOf[selected] || selected);
      const next = e.key === 'j' ? Math.min(ORDER.length - 1, i + 1) : Math.max(0, i - 1);
      select(ORDER[next], { from: 'key' });
      const c = itemControl(ORDER[next]); if (c) c.focus({ preventScroll: true });
    }
  });

`

/** The Documents list: go to the chosen sibling page. */
export const DOCS_MENU_JS = `\
  document.addEventListener('change', (e) => { if (e.target.id === 'docs' && e.target.value) location.href = e.target.value; });
`
