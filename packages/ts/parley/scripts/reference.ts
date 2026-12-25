/**
 * Write the field reference into `docs/guide/`: `blocks.md`, every section `parley schema <name> --md`
 * prints (`src/lib/reference-md.ts`), `schema.json` and `answers.schema.json`, the JSON Schemas `parley schema` and
 * `parley schema --answers` print.
 * `scripts/bundle.ts` writes them; the package ships both for readers on GitHub and npm.
 */
import { format, resolveConfig } from 'prettier'

import { answersSchema } from '../src/lib/answers-schema.ts'
import { documentSchema } from '../src/lib/reference.ts'
import { blocksMarkdown } from '../src/lib/reference-md.ts'

/**
 * The generated files, by name under `docs/guide/` (`dir`). The JSON is formatted by prettier; markdown
 * is left to the repo's markdown formatter, so `blocks.md` is wrapped the way it wants.
 */
export async function referenceFiles(dir: string): Promise<Map<string, string>> {
  const filepath = `${dir}/schema.json`
  const config = (await resolveConfig(filepath)) ?? {}
  return new Map([
    ['blocks.md', blocksMarkdown()],
    ['schema.json', await format(JSON.stringify(documentSchema()), { ...config, filepath })],
    ['answers.schema.json', await format(JSON.stringify(answersSchema()), { ...config, filepath })],
  ])
}
