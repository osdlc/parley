/**
 * Every example document and every block's catalogue example, rendered as a page and as markdown,
 * as a hash per output. `page-identity.test.ts` holds them to `fixtures/example-pages.json`, so a
 * change to how blocks are declared cannot change a page.
 */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { compose, type ParleyDoc } from '../src/lib/compose.ts'
import { renderMarkdown } from '../src/lib/markdown.ts'
import { exampleDoc } from '../src/lib/reference-md.ts'
import { BLOCKS } from '../src/blocks/index.ts'
import { renderPage } from '../src/lib/shell.ts'

const ROOT = join(import.meta.dirname, '../examples')
const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 16)

/** The page and markdown hashes of every example document and catalogue example. */
export function pageHashes(): Record<string, string> {
  const docs: [string, ParleyDoc][] = readdirSync(ROOT, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => [`examples/${f}`, JSON.parse(readFileSync(join(ROOT, f), 'utf8')) as ParleyDoc])
  for (const [type, block] of Object.values(BLOCKS).map((d) => [d.type, d.example] as const))
    docs.push([`block/${type}`, exampleDoc(block)])
  const out: Record<string, string> = {}
  for (const [name, doc] of docs) {
    out[`${name} page`] = hash(renderPage(compose(doc)))
    out[`${name} md`] = hash(renderMarkdown(doc))
  }
  return out
}
