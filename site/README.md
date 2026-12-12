# parley site

parley's site and its slide decks, at https://osdlc.github.io/parley/. A static
[Astro](https://astro.build) site. Decks are markdown files shown by [reveal.js](https://revealjs.com),
on the landing page and at full window size.

## Working here

Node 24 or later and pnpm.

```sh
pnpm install
pnpm run dev     # http://localhost:4360, reloads on save
pnpm run check   # astro check, format, the build, then the leak check over dist/
```

`dev` and `build` first copy the page library and four example documents from the npm package in
`../npm/` into `public/lib/` (`scripts/copy-lib.ts`). A plugin release writes `../npm/`. To work on
the site before one, point `PARLEY_NPM` at a folder with the same layout, such as `packages/parley`
in the source repository after `pnpm run build`.

## Layout

| Path | What |
| --- | --- |
| `src/pages/index.astro` | The landing page |
| `src/pages/slides/[deck].astro` | Each deck at full window size: `/slides/<name>/` |
| `src/pages/try/index.astro` | `/try/`: open, paste or pick a document and review it in the browser, with `lib/page.js` |
| `src/pages/library/index.astro` | `/library/`: the npm package, the page library and the sidecar |
| `scripts/copy-lib.ts` | Copies `../npm/dist/page.js` and the try page's examples into `public/lib/` |
| `src/decks/*.md` | The decks, one markdown file each, with their images in a folder beside them |
| `src/components/Deck.astro` | Turns a deck into reveal.js slides, embedded or full window |
| `src/styles/` | `tokens.css` (colours and type, light and dark), `site.css`, `deck.css` (the decks' theme) |
| `scripts/leak-check.ts` | The leak check over `dist/` |
| `demo/` | The review the launch deck's screenshots come from |

## Writing a deck

Add `src/decks/<name>.md` with a `title` in its frontmatter. A line of `---` ends a slide. Speaker
notes go in an `<aside class="notes">` on the slide. The deck is at `/slides/<name>/`; embed it on
a page with `<Deck deck="<name>" embedded />` inside a `.deck-frame` box.

At full window size: arrow keys move, `s` opens the speaker view, `f` is full screen, `Esc` shows
every slide. Add `?print-pdf` to the address and print to save a PDF.

Slides are 1280 by 720 and scale to fit. Code blocks are highlighted at build time by Astro.

## Publishing

[.github/workflows/pages.yml](../.github/workflows/pages.yml) builds the site on every pull
request that changes it, and on every push to `main` that does it also deploys to GitHub Pages. It
builds with `SITE_URL=https://osdlc.github.io` and `SITE_BASE=/parley`, and runs the leak check
before the deploy: no home or temp-folder path, and no GitHub link off its allowlist.

A plugin release replaces only the paths it builds (the packs, `npm/`, the top-level README, the
license files and `THIRD-PARTY-NOTICES`), so it leaves `site/` and the workflows alone. The workflow
also runs when `npm/` changes, so each release redeploys the site with its `page.js` at
`/parley/lib/page.js`.

[.github/workflows/npm-publish.yml](../.github/workflows/npm-publish.yml) publishes `npm/` to npm
when a GitHub release is published, with trusted publishing.
