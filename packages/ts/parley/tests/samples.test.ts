/**
 * The sample documents in `samples/`, for looking at the page by hand: every block type has one of
 * its own, and all of them pass `parley check` with no warning. They must not ship.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, test } from 'vitest'

import { BLOCK_TYPES } from '../src/blocks/index.ts'
import { checkFile } from '../src/commands/check.ts'
import type { ProjectFiles } from '../src/lib/files.ts'

const PKG = join(import.meta.dirname, '..')
const SAMPLES = join(PKG, 'samples')

const documentsIn = (folder: string) =>
  readdirSync(folder).filter((f) => f.endsWith('.json') && !f.endsWith('.answers.json'))

const blockTypesOf = (file: string) =>
  (JSON.parse(readFileSync(file, 'utf8')) as { blocks: { type: string }[] }).blocks.map(
    (b) => b.type,
  )

describe('samples', () => {
  test('there is one block sample per type in the catalogue, named after it', () => {
    const names = documentsIn(join(SAMPLES, 'blocks')).map((f) => f.replace(/\.json$/, ''))
    expect(names.sort()).toEqual([...BLOCK_TYPES].sort())
  })

  test.each([...BLOCK_TYPES])('the %s sample uses the block', (type) => {
    expect(blockTypesOf(join(SAMPLES, 'blocks', `${type}.json`))).toContain(type)
  })

  // One map, so the checkout's files are listed once.
  const projects = new Map<string, ProjectFiles>()
  const all = ['.', 'blocks'].flatMap((dir) =>
    documentsIn(join(SAMPLES, dir)).map((f) => join(dir, f)),
  )
  test.each(all)('%s passes check with no error and no warning', (file) => {
    expect(checkFile(join(SAMPLES, file), projects)).toEqual({ errors: [], warnings: [] })
  })

  test('the npm package does not list the samples', () => {
    const { files } = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8')) as {
      files: string[]
    }
    expect(files.filter((f) => f.includes('samples'))).toEqual([])
  })
})
