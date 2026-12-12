/**
 * `defineBlock`: how a block declares everything about itself in its own module. The registry
 * (`registry.ts`) takes the definitions; the catalogue, `parley block`, `schema`, the gallery and
 * `check` all read them. A built-in block, one a library caller registers and an extension block
 * (`lib/extensions.ts`, experimental) use it the same way. `docs/extending.md` says what reads each
 * field.
 */
import type { BlockOut, DocMeta, Question } from '../lib/doc.js';
import type { Shape } from '../lib/guard.js';
import { type Category, type Tag } from './taxonomy.js';
import type { BlockBase } from './types.js';
/** What a block may need from the document it sits in: the Storybook base, the repo. */
export interface RenderContext {
    doc: DocMeta;
}
/** The words of a block's field reference: what it is, and what each field means. */
export interface BlockNotes {
    /** What the block is, in a line or two. */
    about: string;
    /** A line per field path (`cells[].state`, as `parley block <type> --field` takes it). */
    fields: Record<string, string>;
    /** Fields that take one of a fixed list, by path. */
    enums?: Record<string, readonly string[]>;
}
export interface BlockModule<B extends BlockBase = BlockBase> {
    /** The block's fields beyond `id`, `type`, `title` and `source`; `check` runs only once they match. */
    shape: Shape;
    render(b: B, ctx: RenderContext): BlockOut;
    /**
     * What the shape cannot say: references between ids, enums, counts, anchors. `at` is the block's
     * place in the document (`blocks[1] (matrix mx)`); every message starts with it or a path under it.
     * `ctx.doc` is the whole document, for a block that names a question.
     */
    check(b: B, at: string, ctx: RenderContext): string[];
    /** Problems that do not fail `check`, once `check` passes. Messages start as in `check`. */
    warn?(b: B, at: string, ctx: RenderContext): string[];
    /** The block as markdown: headings, lists, tables and mermaid fences; no runtime. */
    markdown(b: B, ctx: RenderContext): string;
    /** The markdown heading when the block has no `title`. */
    heading?(b: B): string;
    /** Node ids the block owns beyond its sections (for uniqueness and `about` checks). */
    nodeIds?(b: B, ctx: RenderContext): string[];
    /** Questions the block places in the centre column; they count with the document's. */
    questions?(b: B): Question[];
    /**
     * The block's own styles, added to a page only when a block of this type is on it. A function
     * takes the block and returns the styles it needs (empty for none), so a field value can decide:
     * a block that uses only part of its styles ships only that part. Written already compact: the
     * bundle carries no minifier. Rules use the page's colour tokens, so both themes work. Never put
     * page-wide rules here.
     */
    css?: string | ((b: B) => string);
}
/** A block, declared: its behaviour and its place in the catalogue. */
export interface BlockDef<B extends BlockBase = BlockBase> extends BlockModule<B> {
    /** The `type` a document names: lower-case words joined by `-`. */
    type: string;
    category: Category;
    /** From the closed list in `taxonomy.ts`. */
    tags: readonly Tag[];
    /** One line: what the block shows. */
    summary: string;
    /** A small valid block of this type. It passes `check` and is what `parley block <type>` prints. */
    example: B;
    /** Questions the example names, beside it in the document `questions`. */
    exampleQuestions?: Question[];
    /**
     * The field reference words. A built-in block keeps them in `lib/reference-notes.ts`, which the
     * bundle ships as a file beside it. A block registered from outside carries them here.
     */
    notes?: BlockNotes;
}
/**
 * Checks a block definition and returns it. Throws an `Error` naming the type and the problem, so
 * a bad definition fails where it is written.
 */
export declare function defineBlock<B extends BlockBase>(def: BlockDef<B>): BlockDef<B>;
