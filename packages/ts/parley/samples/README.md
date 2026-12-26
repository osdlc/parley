# Sample documents

Documents for testing the review page. They ship nowhere: they are not in the npm package or in the
skill bundle, and they do not count for the size budget. The documents that ship are in
[`examples/`](../examples/).

- `blocks/<type>.json`: one document per block type, so you can look at each type alone. Each one
  shows the block several times: a typical one, a bigger one, one with long words and labels, and
  its optional fields in use.
- `long-design-review.json`: one long design review, with about 110 blocks and 20 questions. Use it
  to test the contents panel, scrolling and moving around.
- `x/` and `blocks/x/`: the pictures and the short video that the documents show.

The shops and services in them are made up. To see the samples, run from the package folder:

```sh
npx tsx scripts/bundle-entry.ts serve samples/blocks
npx tsx scripts/bundle-entry.ts serve samples
```

With parley installed, `parley serve samples/blocks` does the same. `serve` does not read the
folders inside the one you name, so the second command shows the long document only.

The page saves your answers beside a document as `<id>.answers.json`. Delete those files before you
commit.

A new block type needs a sample here: `tests/samples.test.ts` fails without one. It also fails when
a sample has an error or a warning from `parley check`.
