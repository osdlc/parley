/**
 * Apply edit ops (`DocOp`, lib/items.ts) to a document. Pure: the caller reads and writes the file.
 *
 * Each op acts on the document the ops before it left, and names items by id. A batch is atomic:
 * the first op that cannot apply, or a result that fails `check`, rejects the whole batch and the
 * input is left as it was. Ids are permanent: `doc.set` and `doc.move` refuse a change that would
 * add, drop or rename an item id (a new column may add cells), `doc.add` needs a new id, and an
 * item the block makes up (`derived`) has no object to edit.
 */
import type { ParleyDoc } from './compose.js';
import { type DocOp, type ItemIndex } from './items.js';
export interface OpResult {
    kind: DocOp['kind'];
    item: string;
    /** Where the item sits after the op, as `blocks[1].steps[2]`; for `doc.set`, the field's path. */
    at: string;
    /** On `doc.del`: every id that went with the item, its own first. */
    removed?: string[];
}
export interface EditError {
    /** Which op failed, from 0; none when the batch as a whole fails `check`. */
    op?: number;
    code: string;
    message: string;
    candidates?: string[];
    /** The `check` errors of the result, on `check-failed`. */
    errors?: string[];
}
export type Applied = {
    ok: true;
    doc: ParleyDoc;
    results: OpResult[];
    warnings: string[];
} | ({
    ok: false;
} & EditError);
/** What is wrong with `op` as a `DocOp`, or undefined. For ops read from a file. */
export declare function opProblem(op: unknown): string | undefined;
/**
 * `title` as an id that is new in the document and not in `taken`: lowercase words joined by `-`,
 * then `-2`, `-3` on a clash.
 */
export declare function newId(index: ItemIndex, title: string, taken?: ReadonlySet<string>): string | undefined;
/**
 * Apply `ops` to a copy of `doc`, in order; the result must pass `check`. `doc` is not changed.
 * A field `check` does not know, new in the result, refuses the batch unless `unknownFields` (a
 * mistyped name would otherwise land in the file with only a warning).
 */
export declare function applyOps(doc: unknown, ops: readonly DocOp[], fileStem?: string, opts?: {
    unknownFields?: boolean;
}): Applied;
