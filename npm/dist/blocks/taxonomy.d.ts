/** The categories and tags a block may name. A block's `defineBlock` call is checked against them. */
/** The eight categories, in the order `parley blocks` lists them. */
export declare const CATEGORIES: {
    readonly writing: "Text a reader reads in order: paragraphs, listings, annotated text.";
    readonly media: "Images, video and live Storybook stories.";
    readonly decisions: "What the reviewer decides: questions and weighted options.";
    readonly data: "Facts and numbers in rows, columns and charts.";
    readonly logic: "How control or work moves: sequences, flowcharts, candidates, rules.";
    readonly changes: "What a change does: a diff with findings, ordered operations.";
    readonly work: "Work to do and its state: phases, checklists, dated events.";
    readonly structure: "How things are built: tables and keys, trees, graphs.";
};
export type Category = keyof typeof CATEGORIES;
/** The closed list of tags. A tag outside it fails the catalogue test. */
export declare const TAGS: readonly ["text", "code", "sql", "db", "media", "ui", "storybook", "decision", "numbers", "comparison", "status", "compat", "perf", "trend", "svg", "diagram", "process", "routing", "debug", "rules", "config", "sdlc", "ci", "testing", "coverage", "deps", "api", "risk", "migration", "deploy", "roadmap", "acceptance", "progress", "release", "incident", "dates", "changelog", "commits", "files", "review", "audit", "state-machine", "callout", "quote", "log"];
export type Tag = (typeof TAGS)[number];
