// Tests for build-packs.ts: the note's version line and the checks on the built packs.
//
//   node --test scripts/build-packs.test.ts
import { strict as assert } from 'node:assert'
import { test } from 'node:test'

import { bundleEnv, PACKS, packProblems, stampProblems, withNoteVersion } from './build-packs.ts'

const note = `---
name: parley
description: "Review pages."
version: 0.5.0
license: MIT OR Apache-2.0
---

The core skill.
`

test('withNoteVersion sets the frontmatter version and nothing else', () => {
  const out = withNoteVersion(note, '0.6.0')
  assert.equal(out, note.replace('version: 0.5.0', 'version: 0.6.0'))
  assert.throws(() => withNoteVersion('---\nname: x\n---\n', '1.0.0'), /no version: line/)
})

test('packProblems is empty for packs at the version with the built bundle', () => {
  const bundle = Buffer.from('// parley.mjs')
  const files = new Map<string, Buffer>()
  for (const pack of PACKS) {
    files.set(
      `/r/${pack.manifest}`,
      Buffer.from(JSON.stringify({ name: 'parley', version: '0.6.0' })),
    )
    files.set(`/r/${pack.skill}/parley.mjs`, bundle)
  }
  assert.deepEqual(
    packProblems('/r', '0.6.0', bundle, (p) => files.get(p)),
    [],
  )
})

test('packProblems names a wrong version, a missing pack and a stale bundle', () => {
  const bundle = Buffer.from('// parley.mjs')
  const files = new Map<string, Buffer>()
  const [claude, codex, cursor] = PACKS
  files.set(`/r/${claude!.manifest}`, Buffer.from(JSON.stringify({ version: '0.5.0' })))
  files.set(`/r/${claude!.skill}/parley.mjs`, bundle)
  files.set(`/r/${codex!.manifest}`, Buffer.from(JSON.stringify({ version: '0.6.0' })))
  files.set(`/r/${codex!.skill}/parley.mjs`, Buffer.from('// old'))
  files.set(`/r/${cursor!.manifest}`, Buffer.from(JSON.stringify({ version: '0.6.0' })))
  const problems = packProblems('/r', '0.6.0', bundle, (p) => files.get(p))
  assert.deepEqual(problems, [
    `${claude!.manifest} has version 0.5.0, not 0.6.0`,
    `${codex!.skill}/parley.mjs is not the built bundle`,
    `${cursor!.skill}/parley.mjs is missing`,
    `.pi/packs/parley/package.json is missing`,
  ])
})

const HEAD = '0c9d882913c902a5d56d8d757ab5d065ba4f3f59'

test('bundleEnv names HEAD for the build stamp', () => {
  assert.deepEqual(bundleEnv(HEAD), { PARLEY_BUILD_COMMIT: HEAD })
})

test('stampProblems wants the stamp to name HEAD, not dirty', () => {
  assert.deepEqual(stampProblems('const B="8e5949c7476c 2026-12-22 0c9d882913c9";', HEAD), [])
  assert.deepEqual(stampProblems('const B="8e5949c7476c 2026-12-22 0c9d882913c9-dirty";', HEAD), [
    "parley.mjs's build stamp names 0c9d882913c9 as dirty",
  ])
  assert.deepEqual(stampProblems('const B="8e5949c7476c 2026-12-22 cae256789b85";', HEAD), [
    'parley.mjs has no build stamp naming 0c9d882913c9',
  ])
})
