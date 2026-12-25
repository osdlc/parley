/**
 * The front end alone, `@osdlc/parley/page`: no server, no Node import. A page rendered with
 * `static: true` keeps the reviewer's answers in the browser and exports them as the answers file.
 * The README's page snippet is the `page` region (tests/readme.test.ts holds the two together).
 */
import { expect, test } from 'vitest'

import { checkDoc, renderDoc } from '@osdlc/parley/page'
import type { Page, RenderOptions } from '@osdlc/parley/page'

import { pickACache } from './pick-a-cache.ts'

const doc = pickACache

test('check a document and render a page that needs no server', () => {
  // #region page
  const problems = checkDoc(doc, doc.id)
  const html = renderDoc(doc, undefined, { static: true })
  // #endregion page
  expect(problems).toEqual([])
  expect(html).toContain('<!doctype html>')
  expect(html).toContain('Which cache should the orders API use?')
})

test('a static page and a served page differ', () => {
  const opts: RenderOptions = { static: true }
  expect(renderDoc(doc, undefined, opts)).not.toBe(renderDoc(doc))
})

test('the page type is exported', () => {
  const links: Page['links'] = [{ href: '/d/other', label: 'Other' }]
  expect(renderDoc(doc, links)).toContain('/d/other')
})
