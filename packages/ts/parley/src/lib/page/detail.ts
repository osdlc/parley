/**
 * An item's detail in the reading: a fold (`<details>`) under the item, closed until the item is
 * selected or its fold is opened, so a dense page lays out only what the reader opens.
 */
import type { Section } from '../doc.ts'
import { escapeHtml } from '../doc.ts'

/** One item's fold. `titled`: the summary names the item; else it says its label, "More" by default. */
export function moreHtml(s: Section, body: string, titled: boolean): string {
  const i = escapeHtml(s.id)
  const title = escapeHtml(s.title)
  const label = titled
    ? `${s.n != null ? `<span class="more-n">${s.n}</span>` : ''}<span class="more-t">${title}</span>${s.summary ? `<span class="more-s">${escapeHtml(s.summary.split('\n')[0])}</span>` : ''}`
    : `<span class="more-l">${escapeHtml(s.label ?? 'More')}</span><span class="sr-only"> on ${title}</span>`
  return `<details class="more${titled ? ' titled' : ''}" id="more-${i}" data-more="${i}"><summary>${label}</summary><div class="more-body">${body}</div></details>`
}

/**
 * The block's reading with each item's detail folded in: at the item's slot (`moreSlot`), and
 * after the block for an item with no slot. `foot` adds the item's source links.
 */
export function withDetail(left: string, sections: Section[], foot: (s: Section) => string) {
  const byId = new Map(sections.filter((s) => s.html.trim()).map((s) => [escapeHtml(s.id), s]))
  const placed = new Set<string>()
  const html = left.replace(/<!--more(\+?):(.*?)-->/g, (_, titled: string, id: string) => {
    const s = byId.get(id)
    if (!s || placed.has(id)) return ''
    placed.add(id)
    return moreHtml(s, s.html + foot(s), !!titled)
  })
  const rest = [...byId].filter(([id]) => !placed.has(id)).map(([, s]) => s)
  return rest.length
    ? `${html}<div class="mores">${rest.map((s) => moreHtml(s, s.html + foot(s), true)).join('')}</div>`
    : html
}

export const DETAIL_CSS = `\
/* An item's detail, folded in the reading */
/* One column no wider than the block, so a long title ends in an ellipsis instead of widening it. */
.mores { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; margin-top: 12px; }
.more > summary { display: flex; align-items: baseline; gap: 8px; cursor: pointer; list-style: none; border-radius: var(--radius-sm); }
.more > summary::-webkit-details-marker { display: none; }
.more > summary::before { content: ''; flex: none; align-self: center; width: 6px; height: 6px; border: solid var(--muted); border-width: 0 1.5px 1.5px 0; transform: rotate(-45deg); margin: 0 2px; transition: transform .12s; }
.more[open] > summary::before { transform: rotate(45deg); }
.more.titled { border: 1px solid var(--line); border-radius: var(--radius); background: var(--pane); }
.more.titled > summary { padding: 7px 12px; }
.more.titled > summary:hover { background: var(--code-bg); }
.more.titled[open] > summary { border-bottom: 1px solid var(--line); border-radius: var(--radius) var(--radius) 0 0; }
.more-n { font: 600 10.5px/16px var(--sans); min-width: 16px; padding: 0 4px; border-radius: 999px; background: var(--badge); color: var(--pane); text-align: center; flex: none; }
.more-t { font-weight: 600; flex: none; max-width: 60%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.more-s { color: var(--muted); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.more-l { font-size: 12px; color: var(--muted); }
.more:not(.titled) { margin-top: 4px; }
.more:not(.titled) > summary { display: inline-flex; padding: 1px 6px 1px 2px; }
.more:not(.titled) > summary:hover .more-l { color: var(--fg); }
.more-body { padding: 10px 14px 12px; font-size: 13.5px; cursor: auto; }
.more:not(.titled) > .more-body { padding: 8px 0 2px; }
/* A card whose fold is open takes the whole row. */
.cards > .card:has(> .more[open]) { grid-column: 1 / -1; cursor: auto; }
/* The fold's summary shows the title; its heading stays for screen readers, so the headings in it keep their order. */
.more-body > h2:first-child { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.more-body { position: relative; }
.more-body .kicker { font-size: 12px; color: var(--muted); margin-bottom: 8px; }
.more-body section { margin: 12px 0 0; }
.more-body table { border-collapse: collapse; width: 100%; font-size: 12.5px; }
.more-body th, .more-body td { text-align: left; padding: 5px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
.more-body th { font-size: 10.5px; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); font-weight: 600; }
.more-body tr[data-node] { cursor: pointer; }
.more-body tr[data-node]:hover, .more-body tr[data-node].on { background: var(--accent-soft); }
.more-body .mono { font: 12.5px var(--mono); }
.more-body pre.code { font: 12px/1.5 var(--mono); background: var(--code-bg); border-radius: var(--radius-sm); padding: 10px 12px; overflow-x: auto; white-space: pre-wrap; word-break: break-word; }
.more.on.titled { border-color: var(--accent); }
.dtable .more-row > td { padding: 4px 8px 8px; background: var(--pane); }
.dtable .more-row .more { position: sticky; left: 8px; width: calc(100cqw - 18px); font-family: var(--sans); white-space: normal; }
.dscroll { container-type: inline-size; }
#right .side-detail { margin-top: 6px; border: 1px solid var(--line-strong); border-radius: var(--radius); background: var(--sel-bg); }
/* Go to: the item the reading scrolled to flashes once. */
.goto-flash { animation: goto-flash 1.6s ease-out; }
@keyframes goto-flash { 0%, 40% { box-shadow: 0 0 0 3px var(--accent-soft), 0 0 0 1px var(--accent); } 100% { box-shadow: 0 0 0 0 transparent; } }
svg .goto-flash { animation: goto-flash-svg 1.6s ease-out; }
@keyframes goto-flash-svg { 0%, 40% { filter: drop-shadow(0 0 4px var(--accent)); } 100% { filter: none; } }
`

/**
 * Selecting an item opens its fold, and the fold selection opened closes when the selection moves on;
 * a fold the reader opened stays open. Esc closes the selected item's fold. Printing opens every fold.
 * A copy of the selected item's detail also shows in its Threads section, under its title, so it
 * stays beside the threads when the reading scrolls away or a figure is expanded over it. Go to
 * scrolls the reading to the selected item.
 */
export const DETAIL_JS = `\
  // ---- an item's detail: in its Threads section, and its fold in the reading
  function moreOf(id) { return id ? $('#more-' + CSS.escape(DATA.sectionOf[id] || id)) : null; }
  /** Close the fold an earlier selection opened, and open the selected item's unless \`open\` is false. */
  function openMore(id, open = true) {
    const m = moreOf(id);
    $$('#left .more[data-auto]').forEach((d) => { if (d !== m) { d.open = false; delete d.dataset.auto; } });
    $$('#left .more').forEach((d) => d.classList.toggle('on', d === m));
    if (open && m && !m.open) { m.open = true; m.dataset.auto = ''; }
  }
  /** Esc: close the fold that holds the focus, else the selected item's. True when one closed. */
  function closeMore() {
    const a = document.activeElement; const inside = a && a.closest && a.closest('#left .more[open]');
    const m = inside || moreOf(selected);
    if (!m || !m.open) return false;
    m.open = false; delete m.dataset.auto;
    if (inside) $('summary', m).focus({ preventScroll: true });
    return true;
  }
  // A fold the reader opens or closes is theirs: a later selection leaves it as it is.
  document.addEventListener('click', (e) => { const s = e.target.closest('#left .more > summary'); if (s) delete s.parentElement.dataset.auto; }, true);
  /** A copy of the selected item's detail in its Threads section; the fold in the reading keeps the original. */
  function sideDetail() {
    $$('#right .side-detail').forEach((x) => x.remove());
    const m = moreOf(selected);
    const sec = m && $('#node-' + CSS.escape(DATA.sectionOf[selected] || selected));
    if (!sec) return;
    const copy = $('.more-body', m).cloneNode(true);
    copy.classList.add('side-detail');
    // The copy selects by data-select, so no page query finds a second item or id.
    $$('[id]', copy).forEach((n) => n.removeAttribute('id'));
    $$('[data-node]', copy).forEach((n) => { n.dataset.select = n.dataset.node; n.removeAttribute('data-node'); });
    const t = $(':scope > .node-title', sec);
    if (t) t.after(copy); else sec.prepend(copy);
  }
  /** Scroll the reading to an item and mark it for a moment. */
  function goTo(id) {
    const t = id && ($$('#left [data-node="' + CSS.escape(id) + '"]')[0] || moreOf(id)); if (!t) return;
    if (narrowMq.matches) openRight(false);
    t.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    t.classList.remove('goto-flash'); void t.getBoundingClientRect(); t.classList.add('goto-flash');
    setTimeout(() => t.classList.remove('goto-flash'), 1700);
  }
  $('#goto-here').addEventListener('click', () => goTo(selected));
  // Print opens every fold and data disclosure in the reading, then puts them back; a source excerpt and a diagram's source stay shut.
  let printed = [];
  window.addEventListener('beforeprint', () => { printed = $$('#left details:not([open], .excerpt, .mermaid-src)'); printed.forEach((d) => { d.open = true; }); });
  window.addEventListener('afterprint', () => { printed.forEach((d) => { d.open = false; }); printed = []; });

`
