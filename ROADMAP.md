# Roadmap

parley is becoming a general way to attach an agent to a web page and talk with it. This page
says where parley is going and what is being built now, in order. It has no dates. Issues
and pull requests on any of it are welcome.

## Two layers

1. **Attach**. A person comments on any text or element of any web page, and the agent answers in
   an overlay on that page. The page does not have to know about parley: it can be the app you are
   building on localhost, a staging site, a page of documentation or someone else's site. A
   browser extension puts the overlay on any page; on a page you own, one script tag does the
   same. Each comment reaches the agent as data through the same local server and the same
   commands parley uses today, and the agent replies with one command.
2. **Review**. Today's parley: an agent writes a document of typed blocks, and a person comments,
   answers the questions and gives a verdict. It moves onto the conversation code that Attach is
   built from, with no change to the answers file.

The transport between a page and the agent's server is a public interface, with a test suite any
transport must pass.

## Being built now

In this order:

1. **CI and Changesets.** The gate runs in CI on every pull request, and releases are cut with
   Changesets.
2. **The new review page.** A new shell for the page in two styles, and one dock for the comment
   threads, the questions and the conversation with the agent. Linear documents only.
3. **The canvas.** A document with `layout: canvas` lays its blocks out on a surface the reader
   pans and zooms. The blocks keep their order in the document as the reading order; an optional
   placement on each block says where it sits.
4. **Attach, as its own package.** The thread and anchor format, the page's conversation code
   turned into modules the review page and the overlay share, a typed client, the local server
   keeping threads for a page with no document, the overlay bundle, a script tag entry with a
   demo page, and the skill taught the attach loop.
5. **The browser extension.** One codebase for Chrome and Firefox. A button attaches the overlay to
   the current tab. The extension asks for access only to the tab you click it on. It pairs with
   the local server by a short code that `parley serve` prints.

After that: the review page's comments move onto the shared modules, an agent can ask a parley
question inside a conversation on an attached page, and the format of Attach and the answers file
are declared stable as 1.0.

## Settled

- The package stays `@osdlc/parley` and the command stays `parley`.
- The licence stays MIT OR Apache-2.0.
- One package: the command, the local server and the review page ship together as `@osdlc/parley`.
- The home is this repository, with the package at `packages/ts/parley` and the skill notes at
  `plugin/plugins/parley/`.
- The first release from this repository is 0.6.0.
- The public API for 0.6.0 is agreed: the 0.5.0 exports stay, `createHandler`, `Handler`,
  `HandlerOptions`, `RenderOptions`, `Page` and `CliContext` join them, and the items the README's
  Stability section lists are experimental.
- No existing tool renders typed documents an agent writes and collects structured answers, so
  parley is its own package. The
  [prior art](https://github.com/osdlc/parley/blob/main/packages/ts/parley/docs/guide/design.md#prior-art)
  section lists the nearest ones.
- A page needs nothing for comments to anchor to it. An optional id on an element gives a stable
  anchor.
