/**
 * The shape of document JSON: each field's type, which fields are required, and which keys are
 * known. A block declares its shape once; `checkShape` walks a value against it and names the
 * field in every message, so a block's own `check` and its renderer only see the types they expect.
 * An unknown key is a warning with a "did you mean" when a known key is close.
 *
 * Every message starts with where it is: a JSON path from the document root, 0-based, with the id
 * of each item that has one, e.g. `blocks[1] (matrix mx).cells[0]` or `questions[0] (id q1)`.
 */
/**
 * `string` is a non-empty string when required; `number` a finite number; `scalar` a string,
 * number or boolean; `object` any object; `any` is not checked. A key ending in `?` is optional.
 */
export type Spec = 'string' | 'number' | 'boolean' | 'scalar' | 'object' | 'any' | {
    list: Spec;
} | {
    shape: Shape;
} | {
    either: readonly [Spec, Spec];
} | {
    record: Spec;
} | {
    tagged: string;
    cases: Record<string, Shape>;
};
export type Shape = Record<string, Spec>;
type Optional<T> = {
    [K in keyof T]-?: undefined extends T[K] ? K : never;
}[keyof T];
/**
 * The shape of `T`: one key per field, optional fields marked `?`. Declaring a shape with
 * `satisfies ShapeOf<T>` makes `tsc` fail when the shape and the type drift apart.
 */
export type ShapeOf<T> = {
    [K in Exclude<keyof T, Optional<T>> & string]: Spec;
} & {
    [K in Optional<T> & string as `${K}?`]: Spec;
};
export interface ShapeResult {
    errors: string[];
    warnings: string[];
}
/** The known key an unknown one most likely meant, if any. */
export declare function didYouMean(key: string, known: string[]): string | undefined;
export declare const isObject: (v: unknown) => v is Record<string, unknown>;
/** An id for a message: the string, or `?` for anything else, so a hostile value cannot throw. */
export declare function name(v: unknown): string;
/** `base.field[i]`, with the item's id beside its index when it has one. */
export declare function itemAt(base: string, field: string, i: number, v: unknown): string;
/** A block's place: `blocks[1] (matrix mx)`. */
export declare function blockAt(i: number, b: unknown): string;
/** `base.field`, for a nested object. */
export declare const fieldAt: (base: string, field: string) => string;
/** Check `value` against `shape`. `at` is where the value sits, e.g. `blocks[1] (matrix mx)`. */
export declare function checkShape(value: unknown, shape: Shape, at: string): ShapeResult;
/** A list of objects of `shape`. */
export declare const listOf: (shape: Shape) => Spec;
/** The fields every node carries. */
export declare const NODE: {
    id: "string";
    'source?': "any";
};
export {};
