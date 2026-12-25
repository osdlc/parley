/**
 * Every example document through `check`, `render` (HTML and markdown) and the page `serve`
 * returns. Each must succeed; against another parley, each output must equal the reference's
 * byte for byte after `normalize`.
 */
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

import {
  EXAMPLE_DOCS,
  http,
  normalize,
  SAME_AS_REF,
  sameText,
  Space,
  type Ran,
  type Served,
} from './lib.ts'

const ids = EXAMPLE_DOCS.map((f) => ({
  file: f,
  id: f
    .split('/')
    .pop()!
    .replace(/\.json$/, ''),
}))

/** Runs `args` in both spaces, checks the exit code, and compares the output when they differ. */
async function same(spaces: { mine: Space; ref: Space }, args: string[], code = 0): Promise<Ran> {
  const a = await spaces.mine.run(args)
  expect(a.code, a.stderr).toBe(code)
  if (!SAME_AS_REF) {
    const b = await spaces.ref.run(args, { ref: true })
    sameText('stdout', normalize(a.stdout, spaces.mine.root), normalize(b.stdout, spaces.ref.root))
    sameText('stderr', normalize(a.stderr, spaces.mine.root), normalize(b.stderr, spaces.ref.root))
  }
  return a
}

describe('every example', () => {
  const spaces = { mine: new Space(), ref: new Space() }
  let mine: Served
  let ref: Served | undefined
  beforeAll(async () => {
    for (const s of [spaces.mine, spaces.ref]) s.examples(...EXAMPLE_DOCS)
    ;[mine, ref] = await Promise.all([
      spaces.mine.serve(['docs']),
      SAME_AS_REF ? undefined : spaces.ref.serve(['docs'], { ref: true }),
    ])
  })
  afterAll(async () => {
    await Promise.all([mine?.close(), ref?.close()])
    spaces.mine.remove()
    spaces.ref.remove()
  })

  test.each(ids)('check $file', async ({ id }) => {
    const r = await same(spaces, ['check', `docs/${id}.json`])
    expect(r.stdout).toContain('ok')
  })

  test.each(ids)('render $file', async ({ id }) => {
    const r = await same(spaces, ['render', `docs/${id}.json`])
    expect(r.stdout.startsWith('<!doctype html>')).toBe(true)
  })

  test.each(ids)('render --format md $file', async ({ id }) => {
    const r = await same(spaces, ['render', `docs/${id}.json`, '--format', 'md'])
    expect(r.stdout.startsWith('---\n')).toBe(true)
  })

  test.each(ids)('served page $file', async ({ id }) => {
    const a = await http(mine.port, `/d/${id}`)
    expect(a.status).toBe(200)
    if (!ref) return
    const b = await http(ref.port, `/d/${id}`)
    sameText(
      'the page',
      servedPage(a.body, spaces.mine.root, mine.port),
      servedPage(b.body, spaces.ref.root, ref.port),
    )
    expect(a.headers['content-security-policy']).toBe(b.headers['content-security-policy'])
  })
})

/** A served page also names its server's port, which differs between two servers. */
function servedPage(html: string, root: string, port: number): string {
  return normalize(html, root).replaceAll(`127.0.0.1:${port}`, '127.0.0.1:<port>')
}
