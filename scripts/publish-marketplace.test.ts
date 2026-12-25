// Tests for publish-marketplace.ts: what it changes in a marketplace checkout, and what it leaves.
//
//   node --test scripts/publish-marketplace.test.ts
import { strict as assert } from 'node:assert'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'

import { HARNESSES, type Marketplace, mergeEntry, publish } from './publish-marketplace.ts'

const parley = { name: 'parley', source: './p' }
const craft = { name: 'craft', source: './c', version: '0.10.0' }
const sdlc = { name: 'sdlc', source: './s', version: '0.15.0' }

test('mergeEntry adds parley in name order and keeps the rest', () => {
  const merged = mergeEntry(
    { name: 'osdlc', plugins: [craft, sdlc] },
    { name: 'parley', plugins: [parley] },
    '0.6.0',
  )
  assert.deepEqual(merged, {
    name: 'osdlc',
    plugins: [craft, { ...parley, version: '0.6.0' }, sdlc],
  })
})

test('mergeEntry replaces parley in place', () => {
  const old = { name: 'parley', source: './old', version: '0.5.0' }
  const merged = mergeEntry({ plugins: [sdlc, old, craft] }, { plugins: [parley] }, '0.6.0')
  assert.deepEqual(merged.plugins, [sdlc, { ...parley, version: '0.6.0' }, craft])
})

test('mergeEntry adds no version where the other entries have none', () => {
  const merged = mergeEntry({ plugins: [{ name: 'craft' }] }, { plugins: [parley] }, '0.6.0')
  assert.deepEqual(merged.plugins, [{ name: 'craft' }, parley])
})

/** A parley checkout and a marketplace checkout under a temporary folder. */
function checkouts(run: (parleyDir: string, market: string) => void, piVersion = '0.6.0'): void {
  const root = mkdtempSync(join(tmpdir(), 'parley-marketplace-'))
  const write = (path: string, body: unknown) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), typeof body === 'string' ? body : JSON.stringify(body))
  }
  try {
    for (const name of ['LICENSE-MIT', 'LICENSE-APACHE']) write(`parley/${name}`, name)
    write('market/LICENSE', 'the marketplace terms')
    for (const h of HARNESSES) {
      const version = h.packs.startsWith('.pi') ? piVersion : '0.6.0'
      write(`parley/${h.packs}/parley/${h.manifest}`, { name: 'parley', version })
      write(`parley/${h.packs}/parley/skills/parley/SKILL.md`, 'new')
      write(`market/${h.packs}/parley/skills/gone/SKILL.md`, 'old')
      write(`market/${h.packs}/craft/skills/plan/SKILL.md`, 'craft')
      if (h.marketplace) {
        write(`parley/${h.marketplace}`, { name: 'parley', plugins: [parley] })
        write(`market/${h.marketplace}`, { name: 'osdlc', plugins: [craft, sdlc] })
      }
    }
    run(join(root, 'parley'), join(root, 'market'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test("publish replaces parley's packs, with its licenses, and nothing else", () => {
  checkouts((from, market) => {
    assert.equal(publish(from, market), '0.6.0')
    for (const h of HARNESSES) {
      const pack = join(market, h.packs, 'parley')
      assert.equal(readFileSync(join(pack, 'skills/parley/SKILL.md'), 'utf8'), 'new')
      assert.ok(!existsSync(join(pack, 'skills/gone')))
      assert.equal(readFileSync(join(pack, 'LICENSE-MIT'), 'utf8'), 'LICENSE-MIT')
      assert.equal(readFileSync(join(pack, 'LICENSE-APACHE'), 'utf8'), 'LICENSE-APACHE')
      assert.equal(
        readFileSync(join(market, h.packs, 'craft/skills/plan/SKILL.md'), 'utf8'),
        'craft',
      )
      if (h.marketplace) {
        const manifest = JSON.parse(
          readFileSync(join(market, h.marketplace), 'utf8'),
        ) as Marketplace
        assert.equal(manifest['name'], 'osdlc')
        assert.deepEqual(manifest.plugins, [craft, { ...parley, version: '0.6.0' }, sdlc])
      }
    }
    assert.equal(readFileSync(join(market, 'LICENSE'), 'utf8'), 'the marketplace terms')
  })
})

test('publish changes nothing when the packs differ in version', () => {
  checkouts((from, market) => {
    assert.throws(() => publish(from, market), /differ in version: 0\.6\.0, 0\.5\.0/)
    assert.ok(existsSync(join(market, '.claude-plugin/packs/parley/skills/gone/SKILL.md')))
  }, '0.5.0')
})
