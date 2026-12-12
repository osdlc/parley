/**
 * The block registry: every registered block's definition, and the views of it the commands read.
 * `index.ts` registers the built-in blocks; a library caller may register more, and so does
 * `lib/extensions.ts` for a project's trusted extension blocks (experimental).
 * The objects here are shared and filled in place, so a reader sees a block as soon as it is
 * registered.
 */
import type { Question } from '../lib/doc.js';
import type { BlockDef, BlockModule } from './define.js';
import type { BlockBase } from './types.js';
/** Type to definition, in registration order. */
export declare const BLOCKS: Record<string, BlockDef<any>>;
/** A definition holds its catalogue entry (category, tags, summary), so the catalogue is the registry. */
export declare const CATALOGUE: Record<string, BlockDef<any>>;
/** The minimal example of a type. */
export declare const exampleOf: (type: string) => BlockBase | undefined;
/** The questions the example of a type names. */
export declare const exampleQuestionsOf: (type: string) => Question[] | undefined;
/**
 * Every type in the order `parley blocks` lists them: by category, then as named in
 * `CATALOGUE_ORDER`, then in registration order. Filled in place.
 */
export declare const typeNames: string[];
/** Every type in the order the field reference lists them: registration order. Filled in place. */
export declare const BLOCK_ORDER: string[];
/** Adds a block. Throws when the type is taken, so a second definition cannot replace a first. */
export declare function registerBlock(def: BlockDef<any>): void;
/** Removes a block: tests remove the blocks they add, and a failed extension load rolls back. */
export declare function unregisterBlock(type: string): void;
/** The definition of a type, or undefined for a type nothing registered (including `constructor`). */
export declare function blockModule(type: unknown): BlockModule | undefined;
