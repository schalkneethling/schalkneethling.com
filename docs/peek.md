# Peek: preview cards for links in posts

Peek shows a small card when a reader hovers or focuses a link in a post. The
card holds the linked page's title, a short description, the site's name, and a
preview image. The link itself keeps working exactly as before.

Peek is a progressive enhancement. It relies on three browser features: the
`interestfor` attribute, `popover="hint"`, and CSS anchor positioning. A browser
without `interestfor` shows the plain link, with no fallback script.

## How it works

Nothing is looked up while a reader is on the page. Every preview is prepared
ahead of time, in two stages.

```
1. Refresh (monthly, or by hand)             pnpm refresh:peek
   posts ──> every external link ──> request each page
                                        ├─> src/data/peek-cache/links.json
                                        └─> public/peek-images/<hash>.avif

2. Build                                     pnpm run build
   Peek plugin, for each link in a post:
     has a preview? ──yes──> add interestfor="peek-card" to the link
                             add the preview to the post's data
                    ──no───> leave the link alone
   /peek/<post>.json  <── that post's previews

3. In the browser
   reader points at or focuses a link ──> fetch /peek/<post>.json once
   browser opens the card ──────────────> the script fills it in
```

### Stage 1: the refresh

`scripts/refresh-peek-cache.ts` reads every post, requests each external page
once, and stores what it finds. The
[cache README](../src/data/peek-cache/README.md) lists its options and
describes what each result does to a cache entry.

### Stage 2: the build

`src/lib/peekPlugin.ts` is a plugin for Astro's Markdown processor. It visits
every link in a post and asks one question: is there a preview for this link?

| Link points at | Preview comes from | Has a preview when |
|---|---|---|
| Another post on this site | That post's frontmatter | The post is published |
| A page on another site | `src/data/peek-cache/links.json` | Its cache entry has the status `ok` and a title |

For a link with a preview, the plugin adds `interestfor="peek-card"` to the
link and records the preview. `src/pages/peek/[...slug].json.ts` then writes
each post's previews to `/peek/<post>.json`.

A link without a preview is not touched, so it behaves as a normal link.

An entry keeps the status `ok` through a refresh in which the server blocked
the request or did not answer, so one bad day on another server does not remove
a preview. Only a dead page (HTTP 404 or 410, or a host name that no longer
resolves) loses its preview.

### Stage 3: the browser

`src/components/PeekCard.astro` adds one card to a post page: a
`<peek-card popover="hint" id="peek-card">` custom element. It has no shadow
root, so the site's styles apply to it. Its content is an `<article>` with the
site name and the title, a level four heading, in an `<hgroup>`. Every link
with a preview points at that one card. The browser does the rest: it opens the card on hover or keyboard
focus, anchors it to the link, keeps it open while the pointer is on it, and
closes it on Escape or when the reader moves away.

The element only fills the card in. A post page with previews loads the
element's definition, a script of about 1 KB. The card module and `/peek/<post>.json` are requested the
first time the reader points at or focuses a link with a preview, so a reader
who never does that downloads no preview data. The text is set with `textContent`,
because titles and descriptions come from other sites.

A device without hover gets no card. A long press would show interest there,
and it would compete with the browser's own link menu.

### How the card moves

The card fades in while it grows slightly and slides a short way out from the
link, and it leaves the same way in reverse. This is CSS only, and a reader who
asked for reduced motion gets none of it.

The slide has to start on the link's side of the card, and the browser decides
that side: below the link when there is room, above it when there is not.

```
<peek-card popover id="peek-card">       positioned by the browser; container-type: anchored
  <article class="peek-card-surface">    the visible card; this is what slides and grows
```

An anchored container query (`@container anchored(fallback: flip-block)`)
reports which placement the browser chose, but like every container query it
can only style what is inside the container. That is why the article, not the
popover, carries the background, border, and shadow. A browser without anchored container
queries always slides the card downward.

The View Transitions API is not used here. The browser opens the card, not our
script, and a view transition makes the page ignore the pointer while it runs,
which works against a card that follows the pointer.

## Keeping the cache fresh

The `Refresh Peek cache` workflow runs `pnpm refresh:peek` on the first day of
each month and opens a pull request with the changes. The pull request body is
the refresh report, which lists every dead link and the posts that contain it.

Two things to know about that pull request:

- GitHub does not start other workflows for a pull request that a workflow
  opened with the default token. To run the checks, close and reopen the pull
  request.
- Review the diff of `links.json` like any other content change. The titles
  and descriptions in it are shown to readers.

To refresh by hand:

```sh
pnpm refresh:peek
```

A new post's links have no previews until the next refresh. To add them without
checking every other link again:

```sh
pnpm refresh:peek --only-new
```

## Working on Peek locally

```sh
pnpm dev
```

Open a post in a browser that supports `interestfor` and hover a link.

The plugin reads the cache and the post summaries once, when the dev server
starts. After a refresh, or after changing a post's title or description,
restart the dev server to see the new previews.

Astro keeps rendered Markdown between builds. The plugin's name contains a
fingerprint of the cache and the post summaries, so a change to either changes
Astro's configuration, which makes Astro render the posts again.

## Tests

| What | Where | Run with |
|---|---|---|
| Metadata extraction, link inventory, cache rules, images, the plugin | `tests/peek*.test.ts`, `tests/refreshPeekCache.test.ts` | `pnpm test:unit` |
| The card in a browser: hover, focus, Escape, no-hover devices | `tests/peek.spec.ts` | `pnpm exec playwright test tests/peek.spec.ts` |
