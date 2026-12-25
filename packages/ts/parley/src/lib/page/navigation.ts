/** Navigation: the contents tree, the panes, their fold-outs and tabs, selection and the item keys. */
import type { Section } from '../doc.ts'
import { escapeHtml } from '../doc.ts'
import { PREFS } from './preferences.ts'

/** A screen with room for a floating conversation beside the reading, which then moves aside. */
export const ROOM_MQ = '(min-width: 1000px)'

/** Each column's narrowest, widest and first width, in pixels. */
const PANE_WIDTHS = { nav: [180, 480, 260], right: [300, 760, 400] }

/**
 * Whether the conversation shows as a column, from `r`, what this browser stored: as the reader
 * left it, and at first when the page has questions or findings. In both scripts below.
 */
const RIGHT_COLUMN = `(r==='1'||(r===null&&document.body.hasAttribute('data-details')))`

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
 * keeps, and the pane widths it saved; the storage may hold anything, so an unknown choice is left
 * out and a width is held to its limits. In Bars on a wide screen it opens the columns the reader
 * left open (the contents by default, the conversation when the page has questions or findings);
 * in every other case the panes float and start closed. So the page does not jump when the script
 * starts.
 */
export const PANES_BOOT_JS = `(()=>{const b=document.body,d=document.documentElement,g=(k)=>{try{return localStorage.getItem('parley:'+k)}catch{return null}};for(const[k,o]of${JSON.stringify(PREFS.map((p) => [p.pref, p.choices.filter((c) => c !== p.fallback)]))}){const v=g(k);if(o.includes(v))d.dataset[k]=v}if(d.dataset.style==='bars'&&matchMedia('(min-width: 1101px)').matches){const r=g('pane:right');if(g('pane:nav')!=='0')b.classList.add('nav-open');if${RIGHT_COLUMN}b.classList.add('right-open')}else b.classList.add('floating');for(const[k,[lo,hi]]of Object.entries(${JSON.stringify(PANE_WIDTHS)})){const w=Math.round(g('pane:'+k+':w'));if(w)d.style.setProperty('--'+k+'-w',Math.min(hi,Math.max(lo,w))+'px')}})()`

/**
 * The panes: open and close, float or sit as columns, resize, and the conversation tabs. This and
 * the other parts that interpolate are marked pure, as `VIEWER_CSS` says.
 */
export const DOCKS_JS = /* @__PURE__ */ (() => `\
  // ---- panes: the contents (nav) and the conversation (right) open and close. In the Bars style
  // on a wide screen they are columns beside the reading, and this browser remembers each one's
  // state and width. In the Islands style, and up to 1100 px in either, they float over the reading
  // (body.floating) and start closed; up to 760 px one shows at a time.
  const body = document.body, root = document.documentElement;
  const narrowMq = matchMedia('(max-width: 1100px)'), phoneMq = matchMedia('(max-width: 760px)'), roomMq = matchMedia('${ROOM_MQ}');
  const store = (k, v) => { try { localStorage.setItem('parley:pane:' + k, v); } catch {} };
  const stored = (k) => { try { return localStorage.getItem('parley:pane:' + k); } catch { return null; } };
  const floats = () => root.dataset.style !== 'bars' || narrowMq.matches;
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
    const p = PANES[k], had = !on && p.el.contains(document.activeElement);
    body.classList.remove('still');
    body.classList.toggle(k + '-open', on);
    if (on && phoneMq.matches) openPane(k === 'nav' ? 'right' : 'nav', false);
    if (remember && !floats()) store(k, on ? '1' : '0');
    syncToggles(); marksSoon();
    if (had) focusBack(p.from, p.btn);
    if (!on) { p.from = null; if (k === 'right') body.classList.remove('peek'); }
  }
  /** Move the focus into a floating pane the keyboard opened: it comes after the whole reading. */
  function enterPane(k) {
    const p = PANES[k], from = document.activeElement; if (!p.el.contains(from)) p.from = from;
    const to = k === 'nav' ? $$('.nav-item.on, .nav-item, .nav-block', p.el).filter((x) => x.getClientRects().length).sort((a, b) => b.matches('.on') - a.matches('.on'))[0] : $('[data-tab][aria-selected="true"]', p.el);
    if (to) to.focus({ preventScroll: true });
  }
  function openRight(on) { openPane('right', on); }
  /** The style or the width changed. Floating panes start closed; columns come back as the reader left them. */
  function setFloat() {
    const f = floats(), was = body.classList.contains('floating'); if (f === was) return;
    body.classList.toggle('floating', f);
    const r = stored('right');
    openPane('nav', !f && stored('nav') !== '0');
    openPane('right', !f && (isOpen('right') || ${RIGHT_COLUMN}));
  }
  narrowMq.addEventListener('change', setFloat);
  // Down to a phone's width with both floating panes open: the contents close, as one shows at a time.
  phoneMq.addEventListener('change', () => { if (phoneMq.matches && isOpen('right')) navFold.close(); });
  syncToggles();
  /** The reader has picked a tab since the page opened. */
  let tabPicked = false;
  /** Show a tab. remember: the reader picked it, so this browser opens on it next time. */
  function setTab(t, remember) {
    tab = t; if (remember) { tabPicked = true; store('tab', t); }
    $$('[data-tab]').forEach((b) => { const on = b.dataset.tab === t; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; $('#' + b.getAttribute('aria-controls')).hidden = !on; });
  }
  try { const t = localStorage.getItem('parley:pane:tab'); if (t && $('#tab-' + t)) setTab(t); } catch {}
  /** Open the conversation on the tab that holds el. */
  function reveal(el) { const p = el.closest('.panel'); if (p) { setTab(p.id.slice(6)); openRight(true); } }
  /** A tab's count, beside its name; the threads' also on the conversation button. */
  function tabCount(t, text) {
    text = text ? String(text) : ''; const n = $('#n-' + t);
    if (n) n.textContent = text;
    if (t === 'threads') $('#talk-n').textContent = text;
  }
  const tablist = $('.tabs');
  tablist.addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (!b) return; if (b.dataset.tab === tab && tab === 'threads') closeThread(); setTab(b.dataset.tab, true); });
  tablist.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!step) return;
    e.preventDefault(); const bs = $$('[data-tab]', tablist); const b = bs[(bs.indexOf(e.target) + step + bs.length) % bs.length];
    setTab(b.dataset.tab, true); b.focus();
  });
  // ---- fold-outs: the floating contents, the status island and the corner's settings. With a
  // mouse one opens when the pointer rests on it and closes when the pointer leaves. A press on its
  // button holds it open until Esc, a second press, a press elsewhere or the focus moving elsewhere.
  // One is open at a time. A pointer that has not moved opens nothing: a sheet closed over the button.
  // zones: what the pointer may rest on. btn: takes the focus back. can: whether hover opens it now.
  const folds = [];
  let mouseAt = '';
  addEventListener('pointermove', (e) => { mouseAt = e.clientX + ' ' + e.clientY; }, true);
  function foldOut(zones, btn, shown, show, can) {
    let t = 0, held = false;
    const has = (el) => zones.some((z) => z.contains(el));
    // The button does not count: it keeps the focus after a press, and that must not hold a fold-out hover opened.
    const inside = () => document.activeElement !== btn && has(document.activeElement);
    const set = (on) => {
      if (on) folds.forEach((f) => { if (f !== me) f.close(); });
      const back = !on && inside(); show(on);
      // A pane has given the focus back itself.
      const a = document.activeElement; if (back && (a === body || has(a))) btn.focus({ preventScroll: true });
    };
    const me = {
      has, shown, btn,
      toggle() { clearTimeout(t); held = shown() ? !held : true; set(held); },
      close() { clearTimeout(t); held = false; if (shown()) set(false); },
    };
    const mouse = (e) => e.pointerType === 'mouse' && (!can || can());
    for (const z of zones) {
      z.addEventListener('pointerenter', (e) => { if (!mouse(e)) return; clearTimeout(t); if (!shown() && mouseAt !== e.clientX + ' ' + e.clientY) { held = false; t = setTimeout(() => set(true), 70); } });
      z.addEventListener('pointerleave', (e) => { if (!mouse(e)) return; clearTimeout(t); if (!held) t = setTimeout(() => { if (!held && shown() && !inside()) set(false); }, 260); });
      z.addEventListener('focusout', (e) => { if (e.relatedTarget && !has(e.relatedTarget) && shown()) me.close(); });
    }
    folds.push(me); return me;
  }
  /** Give the focus back to el; hidden, to the button that shows it: a fold-out's or Settings'. Else to other, else to the conversation's button. */
  function focusBack(el, other) {
    const there = (x) => x && x !== body && x.isConnected && x.getClientRects().length > 0;
    if (el && !there(el) && el.closest('#settings')) el = settingsBtn;
    const fold = el && folds.find((f) => f.has(el));
    const to = [el, fold && fold.btn, other, el && el.closest('#conv') && PANES.right.btn].find(there);
    if (to) to.focus({ preventScroll: true });
  }
  // ---- sheets: one keeps what had the focus when it opened, and gives the focus back as it closes
  const sheetFrom = new Map();
  function showSheet(s) { if (s.hidden) sheetFrom.set(s, document.activeElement); s.hidden = false; }
  function hideSheet(s) { if (!s.hidden) { s.hidden = true; focusBack(sheetFrom.get(s)); } }
  document.addEventListener('pointerdown', (e) => folds.forEach((f) => { if (!f.has(e.target)) f.close(); }));
  // Esc closes an open fold-out first, unless it is typed in a field outside it.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || overlayOpen()) return;
    const open = folds.filter((f) => f.shown());
    if (!open.length || $('#qbar-legend:not([hidden])') || (isTyping(e) && !open.some((f) => f.has(e.target)))) return;
    e.stopImmediatePropagation(); open.forEach((f) => f.close());
  });
  // The contents float under the thumb; as a column, the thumb shows and hides it and nothing folds.
  const navFold = foldOut([$('#thumb'), $('#nav-pane')], $('#thumb'), () => floats() && isOpen('nav'), (on) => openPane('nav', on), () => floats());
  /** The thumb, the conversation button, [ and ]. byKey: the focus follows into a floating pane. */
  function togglePane(k, byKey) {
    if (k === 'nav' && floats()) navFold.toggle(); else openPane(k, !isOpen(k), true);
    if (byKey && floats() && isOpen(k)) enterPane(k);
  }
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-toggle]');
    // A click with no detail came from the keyboard or a screen reader.
    if (t) { togglePane(t.dataset.toggle, !e.detail); return; }
    if (e.target.closest('.conv-close')) openPane('right', false, true);
  });
  // [ and ] open and close the contents and the conversation.
  document.addEventListener('keydown', (e) => {
    if ((e.key !== '[' && e.key !== ']') || e.metaKey || e.ctrlKey || e.altKey || isTyping(e) || sheetOpen() || body.classList.contains('viewing')) return;
    e.preventDefault(); togglePane(e.key === '[' ? 'nav' : 'right', true);
  });
  // ---- resizing: as columns, drag a gutter, or focus it and use the arrow keys. Each width is kept per browser.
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
  /**
   * opts.from: where the selection came from ('left', 'nav', 'right', or 'none' to open no pane
   * and scroll nothing). opts.show: show it in the page, as a contents row does.
   * opts.fold: false leaves the item's fold as it is (its own summary was clicked).
   */
  function select(id, opts = {}) {
    const before = selected && DATA.sectionOf[selected];
    selected = id;
    // On a narrow screen the conversation would cover the reading, which holds the item's detail and is where a contents row goes.
    if (id && opts.from !== 'right' && opts.from !== 'none' && opts.open !== false && !((opts.from === 'left' || opts.from === 'nav') && narrowMq.matches)) { setTab('threads'); openRight(true); }
    // Another item was picked: the list, with that item first. A click inside the conversation leaves the thread open.
    if (opts.from !== 'right' && opts.from !== 'none') closeThread();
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
    if (opts.show || opts.from === 'nav') showInPage('n', id);
    else if (opts.from !== 'left') { const target = placeEl(id); if (target) target.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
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
  // A drag or a double click that leaves words selected picked the words, to copy or comment on, not the item under them.
  let downAt = [0, 0];
  document.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; }, true);
  const pickedWords = (e) => (e.detail > 1 || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4) && String(getSelection()).trim() !== '' && left.contains(getSelection().anchorNode);
  document.addEventListener('click', (e) => {
    if (e.target.closest('#viewer, button[type=submit], textarea, input, select, a:not([data-select]):not(.nav-item)')) return;
    // A fold's summary opens or closes it natively; the item is selected and its fold left alone.
    const sum = e.target.closest('#left .more > summary');
    if (sum) { select(sum.parentElement.dataset.more, { from: 'left', fold: false }); return; }
    const sel = e.target.closest('[data-select]');
    if (sel) { e.preventDefault(); select(sel.dataset.select, { show: lightbox.hidden }); return; }
    if (e.target.closest('.thread-on')) return;
    const node = e.target.closest('[data-node]');
    if (!node || (node.closest('#left') && pickedWords(e))) return;
    // On a phone the contents cover the reading, so a row picked there closes them.
    if (node.closest('#nav')) { e.preventDefault(); if (phoneMq.matches) openPane('nav', false); }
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
    // A sheet over the page takes no single key; Esc in a question's words still leaves the question.
    if ((isTyping(e) && !(e.key === 'Escape' && e.target.closest('#qpane'))) || (sheetOpen() && e.key !== 'Escape')) return;
    if (!lb && (e.key === 'n' || e.key === 'p' || e.key === 'N' || e.key === 'P')) { e.preventDefault(); stepQuestion(e.key.toLowerCase() === 'n' ? 1 : -1, e.shiftKey); return; }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('#left [data-node][tabindex]')) { e.preventDefault(); select(e.target.dataset.node, { from: 'left' }); return; }
    // Esc takes one step at a time: the new-thread form, the open thread, the question, the item's fold, the selection, a floating conversation. What
    // lies over the page closes first: a sheet, the meter's legend, the button on selected words.
    if (e.key === 'Escape' && !overlayOpen() && anno.hidden && !$('#qbar-legend:not([hidden])') && !leaveForm() && !(right.getClientRects().length && closeThread()) && !leaveQuestion() && !closeMore()) { if (selected) select(null); else if (floats()) openRight(false); }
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
