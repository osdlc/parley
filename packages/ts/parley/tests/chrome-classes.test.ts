/**
 * The chrome and the blocks share one stylesheet, so a class the chrome styles on its own must not
 * be one a block renders: a matrix's `corner` cell once took the corner island's fixed place.
 */
import { expect, test } from 'vitest'

import { galleryCases } from '../scripts/gallery-cases.ts'
import { renderDoc } from '../src/lib/compose.ts'
import { CHROME_CSS } from '../src/lib/page/chrome.ts'
import { MARKS_CSS } from '../src/lib/page/marks.ts'
import { THREAD_VIEW_CSS } from '../src/lib/page/thread-view.ts'

/** The class each selector starts from, past any `:root…` or `body…`: `.island .qbar` gives `island`. */
function leadingClasses(css: string): Set<string> {
  const out = new Set<string>()
  // What a selector asks of others, in `:has(…)` or `:not(…)`, is not styled by it.
  let bare = css.replace(/\/\*[\s\S]*?\*\//g, '')
  for (let was = ''; was !== bare;)
    [was, bare] = [bare, bare.replace(/:(?:has|not)\([^()]*\)/g, '')]
  const rules = bare.matchAll(/([^{}]+)\{/g)
  for (const [, list] of rules)
    for (const selector of list!.trim().split(/,\s*(?![^(]*\))/)) {
      const own = selector.replace(/^(?::root|body)\S*\s+/g, '').replace(/^body\S*\s+/, '')
      for (const [, name] of own.split(/[\s>+~]+/)[0]!.matchAll(/\.([a-zA-Z][\w-]*)/g))
        out.add(name!)
    }
  return out
}

test('no block renders a class the chrome styles', () => {
  const chrome = leadingClasses(CHROME_CSS + MARKS_CSS + THREAD_VIEW_CSS)
  // The reading's own column, which the pins hang on.
  chrome.delete('left-inner')
  expect([...chrome]).toEqual(expect.arrayContaining(['island', 'line', 'pin', 'thread-head']))
  const clash = new Set<string>()
  for (const { type, doc, problems } of galleryCases()) {
    if (problems.length) continue
    const html = renderDoc(doc, undefined, { static: true })
    const reading = html.slice(
      html.indexOf('<div class="left-inner">') + 24,
      html.indexOf('data-gutter="right"'),
    )
    for (const [, names] of reading.matchAll(/class="([^"]*)"/g))
      for (const name of names!.split(/\s+/)) if (chrome.has(name)) clash.add(`${type}: ${name}`)
  }
  expect([...clash]).toEqual([])
})
