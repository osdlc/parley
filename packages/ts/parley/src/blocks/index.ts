/**
 * The built-in blocks: a list of imports, each a `defineBlock` in its own module. They register in
 * the order the field reference lists them. A library caller adds more with `registerBlock`, and a
 * project through `parley.config.json` (`lib/extensions.ts`, experimental).
 */
import annotatedText from './annotated-text.ts'
import chart from './chart.ts'
import checklist from './checklist.ts'
import code from './code.ts'
import codeFlow from './code-flow.ts'
import diff from './diff.ts'
import figure from './figure.ts'
import finding from './finding.ts'
import heading from './heading.ts'
import matrix from './matrix.ts'
import metrics from './metrics.ts'
import operations from './operations.ts'
import plan from './plan.ts'
import precedence from './precedence.ts'
import prose from './prose.ts'
import question from './question.ts'
import schema from './schema.ts'
import steps from './steps.ts'
import story from './story.ts'
import table from './table.ts'
import timeline from './timeline.ts'
import trace from './trace.ts'
import tradeoffs from './tradeoffs.ts'
import tree from './tree.ts'
import workflow from './workflow.ts'
import { BAR_CSS } from './table.ts'
import { BLOCK_ORDER, blockModule, registerBlock } from './registry.ts'
import type { Block } from './types.ts'

export type { BlockDef, BlockModule, BlockNotes, RenderContext } from './define.ts'
export { defineBlock } from './define.ts'
export {
  BLOCK_ORDER,
  BLOCKS,
  blockModule,
  CATALOGUE,
  exampleOf,
  exampleQuestionsOf,
  registerBlock,
  typeNames,
  unregisterBlock,
} from './registry.ts'

for (const def of [
  prose,
  heading,
  code,
  figure,
  story,
  steps,
  finding,
  question,
  annotatedText,
  schema,
  operations,
  matrix,
  trace,
  precedence,
  plan,
  checklist,
  codeFlow,
  workflow,
  diff,
  metrics,
  table,
  chart,
  timeline,
  tree,
  tradeoffs,
]) {
  registerBlock(def)
}

/** The styles the blocks need, each distinct text once, in the order the blocks first ask for it. */
export function blockCss(blocks: readonly Block[]): string {
  const seen = new Set<string>()
  for (const b of blocks) {
    const css = blockModule(b.type)?.css
    const text = typeof css === 'function' ? css(b) : css
    if (text) seen.add(text)
  }
  // The bar rules serve table and tree both, so a page ships them once.
  const bar = blocks.some((b) => b.type === 'table' || b.type === 'tree') ? BAR_CSS : ''
  return bar + [...seen].join('')
}

/** Every block type in registration order, for messages. Filled as blocks register. */
export const BLOCK_TYPES = BLOCK_ORDER
