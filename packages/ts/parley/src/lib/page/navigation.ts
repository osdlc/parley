/** Navigation: the contents tree, the panes and tabs, selection and the item keys. */
import type { Section } from '../doc.ts'
import { escapeHtml } from '../doc.ts'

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
 * Runs before the first paint: on a wide screen it collapses the panes this browser keeps as rails
 * and opens the pinned panes it left open (the contents by default, the conversation when the page
 * has questions or findings). It sets the widths it saved and the theme, text size and density, so
 * the page does not jump when the script starts.
 */
export const PANES_BOOT_JS = `(()=>{const b=document.body,g=(k)=>{try{return localStorage.getItem('parley:pane:'+k)}catch{return null}};if(matchMedia('(min-width: 1101px)').matches){const r=g('right'),o={nav:g('nav')!=='0',right:r==='1'||(r===null&&b.hasAttribute('data-details'))};for(const k in o)if(g(k+':mode')==='rail')b.classList.add(k+'-rail');else if(o[k])b.classList.add(k+'-open')}for(const k of['nav','right']){const w=g(k+':w');if(w)document.documentElement.style.setProperty('--'+k+'-w',w+'px')}for(const[k,o]of[['theme','system'],['text','normal'],['density','normal']])try{const v=localStorage.getItem('parley:'+k);if(v&&v!==o)document.documentElement.dataset[k]=v}catch{}})()`

/** The panes: open and close, resize, the conversation tabs, and the bottom tabs on a phone. */
export const DOCKS_JS = `\
  // ---- panes: the contents (nav) and the conversation (right) open and close. Wide, they sit
  // beside the reading and this browser remembers each one's state and width. Up to 1100 px they
  // float over it, one at a time; up to 760 px the bottom tabs switch between them. Wide, a pane
  // can also be a rail (see rails below): there <k>-open means its overlay is showing.
  const body = document.body;
  const narrowMq = matchMedia('(max-width: 1100px)');
  const store = (k, v) => { try { localStorage.setItem('parley:pane:' + k, v); } catch {} };
  const panes = { nav: $('#nav-pane'), right: $('#conv') };
  const railOf = (k) => $('[data-rail="' + k + '"]');
  const isRail = (k) => !narrowMq.matches && body.classList.contains(k + '-rail');
  const isOpen = (k) => body.classList.contains(k + '-open');
  // held: the overlay stays until dismissed. opens: counts opens, so a click that reopens it wins.
  const held = {}, railT = {}, opens = { nav: 0, right: 0 };
  let railQuiet = false;
  let tab = 'threads';
  function syncBars() {
    $$('[data-toggle], [data-rail]').forEach((b) => b.setAttribute('aria-expanded', String(isOpen(b.dataset.toggle || b.dataset.rail))));
    $$('[data-pane]').forEach((x) => { x.checked = body.classList.contains(x.dataset.pane + '-open'); });
    const view = body.classList.contains('nav-open') && narrowMq.matches ? 'nav' : body.classList.contains('right-open') ? (tab === 'questions' ? 'questions' : 'threads') : 'read';
    $$('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
  }
  /** Open or close a pane. remember: the reader did it, so a wide screen keeps it for next time. */
  function openPane(k, on, remember) {
    const was = isOpen(k);
    body.classList.toggle(k + '-open', on);
    if (on && narrowMq.matches) body.classList.remove((k === 'nav' ? 'right' : 'nav') + '-open');
    // A rail's overlay is held until dismissed, and closing it gives the focus back to the rail.
    if (isRail(k)) { clearTimeout(railT[k]); held[k] = on; if (on) opens[k]++; else if (was && panes[k].contains(document.activeElement)) railFocus(k); }
    else if (remember && !narrowMq.matches) store(k, on ? '1' : '0');
    syncBars();
  }
  function openRight(on) { openPane('right', on); }
  // Up to 1100 px the panes float, so the page opens with both closed.
  function setNarrow() { body.classList.toggle('narrow', narrowMq.matches); if (narrowMq.matches) body.classList.remove('nav-open', 'right-open'); syncBars(); }
  setNarrow(); narrowMq.addEventListener('change', setNarrow);
  /** Show a tab. remember: the reader picked it, so this browser opens on it next time. */
  function setTab(t, remember) {
    tab = t; if (remember) store('tab', t);
    $$('[data-tab]').forEach((b) => { const on = b.dataset.tab === t; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; $('#' + b.getAttribute('aria-controls')).hidden = !on; });
    syncBars();
  }
  try { const t = localStorage.getItem('parley:pane:tab'); if (t && $('#tab-' + t)) setTab(t); } catch {}
  /** Open the conversation on the tab that holds el. */
  function reveal(el) { const p = el.closest('.panel'); if (p) { setTab(p.id.slice(6)); openRight(true); } }
  /** A tab's count, beside its name and on its bottom tab. */
  function tabCount(t, text) {
    text = text ? String(text) : ''; const n = $('#n-' + t), v = $('#v-' + t);
    if (n) n.textContent = text; if (v) v.textContent = text.split(' ')[0];
    // The rail counts threads and open questions, named in words.
    tally($('#r-' + t), parseInt(text, 10) || 0, t === 'threads' ? ' thread' : ' open question');
  }
  const tablist = $('.tabs');
  tablist.addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) setTab(b.dataset.tab, true); });
  tablist.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!step) return;
    e.preventDefault(); const bs = $$('[data-tab]', tablist); const b = bs[(bs.indexOf(e.target) + step + bs.length) % bs.length];
    setTab(b.dataset.tab, true); b.focus();
  });
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-toggle]');
    if (t) { openPane(t.dataset.toggle, !body.classList.contains(t.dataset.toggle + '-open'), true); return; }
    // A pane's pin button picks pinned or rail in Settings, which keeps the choice.
    const pin = e.target.closest('[data-pin]');
    if (pin) { $('#' + pin.dataset.pin + '-mode [data-mode="' + (pin.getAttribute('aria-pressed') === 'true' ? 'rail' : 'pin') + '"]').click(); return; }
    const v = e.target.closest('[data-view]'); if (!v) return;
    const view = v.dataset.view;
    if (view === 'nav') openPane('nav', true);
    else if (view === 'read') { body.classList.remove('nav-open', 'right-open'); syncBars(); }
    else { setTab(view, true); openPane('right', true, true); }
  });
  // [ and ] open and close the contents and the conversation.
  document.addEventListener('keydown', (e) => {
    if ((e.key !== '[' && e.key !== ']') || e.metaKey || e.ctrlKey || e.altKey || e.target.matches('textarea, input, select') || body.classList.contains('viewing')) return;
    const k = e.key === '[' ? 'nav' : 'right'; openPane(k, !body.classList.contains(k + '-open'), true);
  });
  // ---- rails: on a wide screen each pane is pinned (a column, as above) or a rail, a narrow strip
  // that opens the pane over the reading. Hover opens it after a short delay and leaving closes it;
  // focus on the rail opens it at once. A click on the rail, a click inside the pane, or an
  // explicit open (m, c, ], the toggle) holds it open until Esc, a click on the rail or a click
  // elsewhere. A selection opens the conversation, as in pinned mode. Settings keeps the choice
  // per browser and pane.
  const RAIL_OPEN_MS = 250, RAIL_CLOSE_MS = 300;
  /** Focus the rail without opening its pane again. */
  function railFocus(k) { railQuiet = true; railOf(k).focus({ preventScroll: true }); railQuiet = false; }
  /** Pinned or rail. init: the stored choice on load, which opens and closes nothing. */
  function setRail(k, on, init) {
    const inside = panes[k].contains(document.activeElement);
    body.classList.toggle(k + '-rail', on);
    $$('[data-pin="' + k + '"]').forEach((b) => b.setAttribute('aria-pressed', String(!on)));
    // Settings' open checkbox is for a pinned pane; its row goes when neither pane is pinned.
    const box = $('[data-pane="' + k + '"]'); box.parentElement.hidden = on;
    box.closest('.menu-row').hidden = $$('[data-pane]').every((x) => x.parentElement.hidden);
    if (!init && !narrowMq.matches) {
      if (on) { body.classList.remove(k + '-open'); if (inside) railFocus(k); }
      else openPane(k, true, true);
    }
    syncBars();
  }
  /** Hover or focus: open the pane, not held. */
  const railPeek = (k) => { if (isRail(k) && !isOpen(k)) { openPane(k, true); held[k] = false; } };
  for (const k of ['nav', 'right']) {
    const r = railOf(k), p = panes[k];
    const mouse = (e) => e.pointerType === 'mouse' && isRail(k);
    const away = (el) => !r.contains(el) && !p.contains(el);
    r.addEventListener('pointerenter', (e) => { if (!mouse(e)) return; clearTimeout(railT[k]); if (!isOpen(k)) railT[k] = setTimeout(() => railPeek(k), RAIL_OPEN_MS); });
    p.addEventListener('pointerenter', (e) => { if (mouse(e)) clearTimeout(railT[k]); });
    for (const el of [r, p]) {
      el.addEventListener('pointerleave', (e) => {
        if (!mouse(e)) return; clearTimeout(railT[k]);
        if (isOpen(k) && !held[k]) railT[k] = setTimeout(() => { if (!held[k] && !p.contains(document.activeElement)) openPane(k, false); }, RAIL_CLOSE_MS);
      });
      el.addEventListener('focusout', (e) => { if (isRail(k) && isOpen(k) && !held[k] && away(e.relatedTarget) && !p.matches(':hover')) openPane(k, false); });
    }
    r.addEventListener('focus', () => { if (!railQuiet) railPeek(k); });
    r.addEventListener('click', () => {
      if (!isRail(k)) return;
      if (isOpen(k) && held[k]) { openPane(k, false); return; }
      openPane(k, true);
      const f = k === 'nav' ? $('#nav .nav-item.on') || $('#nav .nav-item, #nav .nav-block') : $('#conv [role="tab"][aria-selected="true"]');
      if (f) f.focus({ preventScroll: true });
    });
    p.addEventListener('pointerdown', () => { if (isRail(k) && isOpen(k)) held[k] = true; });
  }
  // A click outside an open overlay closes it, unless the click opened it again.
  document.addEventListener('click', (e) => {
    if (e.target.closest('.sheet, #lightbox, #viewer, #anno, .qpop')) return;
    for (const k of ['nav', 'right']) {
      if (!isRail(k) || !isOpen(k) || railOf(k).contains(e.target) || panes[k].contains(e.target)) continue;
      const n = opens[k]; setTimeout(() => { if (opens[k] === n && isOpen(k)) openPane(k, false); });
    }
  }, true);
  // Esc closes the open overlays first, unless it is typed in a field outside them.
  document.addEventListener('keydown', (e) => {
    const ks = ['nav', 'right'].filter((k) => isRail(k) && isOpen(k));
    if (e.key !== 'Escape' || !ks.length || overlayOpen() || (e.target.matches('textarea, input, select') && !e.target.closest('#nav-pane, #conv'))) return;
    e.stopImmediatePropagation(); ks.forEach((k) => openPane(k, false));
  });
  // ---- resizing: drag a gutter, or focus it and use the arrow keys. Each width is kept per browser.
  const WIDTHS = { nav: [180, 480, 260], right: [300, 760, 400] };
  function paneWidth(k) { return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--' + k + '-w')) || WIDTHS[k][2]; }
  function setWidth(k, w) {
    w = Math.round(Math.max(WIDTHS[k][0], Math.min(WIDTHS[k][1], w)));
    document.documentElement.style.setProperty('--' + k + '-w', w + 'px');
    $('[data-gutter="' + k + '"]').setAttribute('aria-valuenow', String(w));
    return w;
  }
  for (const g of $$('[data-gutter]')) {
    const k = g.dataset.gutter; const dir = k === 'nav' ? 1 : -1;
    g.setAttribute('aria-valuemin', String(WIDTHS[k][0])); g.setAttribute('aria-valuemax', String(WIDTHS[k][1])); g.setAttribute('aria-valuenow', String(paneWidth(k)));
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
  function tally(el, n, one) { if (!el) return; el.hidden = !n; el.textContent = String(n); el.title = n + one + (n === 1 ? '' : 's'); el.setAttribute('role', 'img'); el.setAttribute('aria-label', el.title); }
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
      const nq = $(':scope > .nav-q', row); tally(nq, sum(q), ' unanswered question');
      if (nq) { const b = sum(qb), h = sum(qh); nq.classList.toggle('pri-high', b + h > 0); if (b) nq.title += ', ' + b + ' blocking'; if (h) nq.title += ', ' + h + ' high priority'; if (b + h) nq.setAttribute('aria-label', nq.title); }
      tally($(':scope > .nav-c', row), sum(c), ' thread');
    });
  }

`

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
  /**
   * opts.from: where the selection came from ('left', 'nav', 'right', or 'none' to open no pane
   * and scroll nothing). opts.stay: keep the conversation on its tab (a link in a question).
   * opts.fold: false leaves the item's fold as it is (its own summary was clicked).
   */
  function select(id, opts = {}) {
    const before = selected && DATA.sectionOf[selected];
    selected = id;
    if (!id) { if (narrowMq.matches) openRight(false); }
    // On a narrow screen the conversation would cover the reading, which holds the item's detail.
    else if (opts.from !== 'right' && opts.from !== 'none' && opts.open !== false && !opts.stay && !(opts.from === 'left' && narrowMq.matches)) { setTab('threads'); openRight(true); }
    const section = id && DATA.sectionOf[id];
    openMore(id, opts.fold !== false);
    // A selected item inside a closed fold (a tree folder) or a hidden steps frame is brought into view.
    if (id) $$('#left [data-node="' + CSS.escape(id) + '"]').forEach(revealNode);
    $$('[data-node]').forEach((el) => el.classList.toggle('on', el.dataset.node === id || (el.classList.contains('node') && el.dataset.node === section)));
    markLightbox(); sideDetail();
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
    if (opts.from !== 'left') {
      const target = $$('#left [data-node="' + CSS.escape(id) + '"]')[0] || moreOf(id);
      if (target) target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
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
  function itemKeys() {
    $$('#left [data-node]').forEach((el) => {
      if (el.hasAttribute('tabindex') || el.matches('button, a[href]') || el.querySelector('.node-btn')) return;
      el.tabIndex = 0;
      // A step is a button. Any other item keeps its own role, so a row stays a row; one shared hint says Enter does something.
      if (el instanceof SVGElement) { el.setAttribute('role', 'button'); el.setAttribute('aria-label', stepName(el)); }
      else el.setAttribute('aria-describedby', 'item-hint');
    });
  }
  itemKeys();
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
  document.addEventListener('click', (e) => {
    if (e.target.closest('#viewer, button[type=submit], textarea, input, select, a:not([data-select]):not(.nav-item)')) return;
    // A fold's summary opens or closes it natively; the item is selected and its fold left alone.
    const sum = e.target.closest('#left .more > summary');
    if (sum) { select(sum.parentElement.dataset.more, { from: 'left', fold: false }); return; }
    const sel = e.target.closest('[data-select]');
    if (sel) { e.preventDefault(); select(sel.dataset.select, { stay: !!sel.closest('#qpane') }); return; }
    const node = e.target.closest('[data-node]');
    // Selecting text in a code listing to copy it must not also open its details.
    const listing = node && node.classList.contains('code-block') && e.target.closest('pre');
    if (listing && String(getSelection()).trim() && listing.contains(getSelection().anchorNode)) return;
    if (!node) return;
    if (node.closest('#nav')) { e.preventDefault(); if (narrowMq.matches || isRail('nav')) openPane('nav', false); }
    const from = node.closest('#right') ? 'right' : node.closest('#nav') ? 'nav' : 'left';
    select(node.dataset.node, { from });
  });
  // Hovering a step on either side gives the SQL it explains a faint wash.
  const hoverable = (e) => e.target.closest('#left [data-node], #nav [data-node], #right .node[data-node]');
  document.addEventListener('mouseover', (e) => { const n = hoverable(e); if (n) peek(n.dataset.node, true); });
  document.addEventListener('mouseout', (e) => { const n = hoverable(e); if (n) peek(n.dataset.node, false); });
  window.addEventListener('hashchange', () => { const id = location.hash.slice(1); if (id && id !== selected && (DATA.sectionOf[id] || id === DATA.doc)) select(id); });
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || body.classList.contains('viewing')) return;
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('#lightbox [data-select][tabindex]')) { e.preventDefault(); select(e.target.dataset.select); return; }
    // j k n p move the page behind an expanded figure; Tab moves between its steps instead.
    const lb = body.classList.contains('lb-open');
    const typing = e.target.matches('textarea, input:not([type=radio]):not([type=checkbox]), select');
    if (!lb && !typing && (e.key === 'n' || e.key === 'p' || e.key === 'N' || e.key === 'P')) { e.preventDefault(); stepQuestion(e.key.toLowerCase() === 'n' ? 1 : -1, e.shiftKey); return; }
    if (e.target.matches('textarea, input, select')) return;
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('#left [data-node][tabindex]')) { e.preventDefault(); select(e.target.dataset.node, { from: 'left' }); return; }
    // Esc closes the item's fold first, then clears the selection.
    if (e.key === 'Escape' && !lb && !closeMore()) select(null);
    if (!lb && (e.key === 'j' || e.key === 'k')) {
      const i = ORDER.indexOf(DATA.sectionOf[selected] || selected);
      const next = e.key === 'j' ? Math.min(ORDER.length - 1, i + 1) : Math.max(0, i - 1);
      select(ORDER[next]);
      const c = itemControl(ORDER[next]); if (c) c.focus({ preventScroll: true });
    }
  });

`

/** The Documents list: go to the chosen sibling page. */
export const DOCS_MENU_JS = `\
  document.addEventListener('change', (e) => { if (e.target.id === 'docs' && e.target.value) location.href = e.target.value; });
`
