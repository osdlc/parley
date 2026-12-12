import type { Block } from './types.js';
export type { BlockDef, BlockModule, BlockNotes, RenderContext } from './define.js';
export { defineBlock } from './define.js';
export { BLOCK_ORDER, BLOCKS, blockModule, CATALOGUE, exampleOf, exampleQuestionsOf, registerBlock, typeNames, unregisterBlock, } from './registry.js';
/** The styles the blocks need, each distinct text once, in the order the blocks first ask for it. */
export declare function blockCss(blocks: readonly Block[]): string;
/** Every block type in registration order, for messages. Filled as blocks register. */
export declare const BLOCK_TYPES: string[];
