# My Musings and Writing - schalkneethling.com

[![Netlify Status](https://api.netlify.com/api/v1/badges/ab99bc54-9a7a-4cdc-8907-c8105deb01bd/deploy-status)](https://app.netlify.com/sites/schalkneethling-com/deploys)

This is the code for my personal blog where I write about my thoughts, experiences, and learnings. I use this blog as a way to document my journey and share my knowledge with others.

## 🧞 Commands

All commands are run from the root of the project, from a terminal:

| Command                       | Action                                           |
| :---------------------------- | :----------------------------------------------- |
| `pnpm install`                | Installs dependencies                            |
| `pnpm dev`                    | Starts local dev server at `localhost:4321`      |
| `pnpm run generate:og`        | Generates per-post Open Graph card images        |
| `pnpm run build`              | Generates Open Graph cards and builds to `dist/` |
| `pnpm preview`                | Preview your build locally, before deploying     |
| `pnpm post:publish <slug>`    | Preview promoting a draft to a published post    |
| `pnpm post:verify <slug>`     | Build and confirm a post is published by it      |
| `pnpm post:await-deploy`      | Wait for a commit to deploy, then check posts    |
| `pnpm post:verify-live`       | Check posts are live and listed in production    |
| `pnpm run typecheck`          | Typecheck the project with `astro check`         |
| `pnpm run test:a11y`          | Run Playwright axe accessibility tests           |
| `pnpm run a11y:viewer`        | Open the generated axe aggregate report viewer   |
| `pnpm standard-site:validate` | Build and validate Standard.site discovery links |
| `pnpm astro ...`              | Run CLI commands like `astro add`, `astro check` |
| `pnpm astro -- --help`        | Get help using the Astro CLI                     |

## Open Graph cards

Blog post social cards are generated at build time with
[`@schalkneethling/opengraph-cards-maker`](https://github.com/schalkneethling/opengraph-cards-maker).
Each card shows the title of the post next to a cup of coffee, with a symbol for
the topic of the post drawn in the milk.

- Generator script: [`scripts/generate-og-cards.mjs`](scripts/generate-og-cards.mjs)
- Card design, as a visualizer for the card maker: [`scripts/latte-art/`](scripts/latte-art/)
- Generated source output: `public/og/posts/`
- Built output: `dist/og/posts/`
- Metadata wiring:
  - [`src/pages/posts/[...slug].astro`](src/pages/posts/[...slug].astro)
  - [`src/layouts/MarkdownPostLayout.astro`](src/layouts/MarkdownPostLayout.astro)
  - [`src/layouts/BaseLayout.astro`](src/layouts/BaseLayout.astro)

`public/og/` is ignored because the cards are reproducible build output. Run
`pnpm run generate:og` after changing post frontmatter, the generator script, or
the card design. The full `pnpm run build` command runs this automatically.

The first tag of a post that has a drawing decides which cup it gets, and a post
without such a tag gets a fern. The drawings and the tags that lead to them are
in [`scripts/latte-art/symbols.ts`](scripts/latte-art/symbols.ts). To cover a new
topic, add its tag to `symbolByTag` there.

The title is set as large as fits next to the cup. The build stops and names the
post when a title is too long. Add a shorter `ogCardText` to the frontmatter of
that post, which replaces the title on the card only.

## Standard.site

The blog is adopting [Standard.site](https://standard.site/) as an AT Protocol
metadata, discovery, and verification layer. The website remains the canonical
reading experience.

See the [Standard.site adoption policy](docs/standard-site-adoption.md) for
content eligibility, rollout, record storage, safeguards, and the scope of the
initial integration phases. The
[publishing and authentication workflow](docs/standard-site-publishing-workflow.md)
records how the site will generate and safely synchronize AT Protocol records.

### Publishing a new post

Every new post records whether it goes to Standard.site, with
`standardSite.publish` set to `true` or `false`, and `pnpm post:publish`
refuses a draft without that decision. Write the post as a draft and publish
it with the procedure in [Publishing a post](docs/publishing-posts.md), then
allow the canonical page to deploy as before.

To publish the post to Standard.site as well:

1. Add the explicit selection to the post frontmatter:

   ```yaml
   standardSite:
     publish: true
   ```

2. Include that selection in the post pull request, merge it, and allow the
   canonical page to deploy.
3. From an updated `main`, inspect the offline plan:

   ```sh
   pnpm standard-site:generate
   ```

4. Run the authenticated, read-only preflight:

   ```sh
   pnpm standard-site:sync
   ```

5. Create the document record explicitly:

   ```sh
   pnpm standard-site:sync --write
   ```

   Write mode persists the returned `documentAtUri` in the post frontmatter.
   Commit that one-line identifier change in a small follow-up pull request.

6. After the identifier pull request deploys, validate the production post with
   the [Standard.site Validator](https://site-validator.fly.dev/).

### Updating a published post

A document record does not follow later edits to its post by itself. After the
edited post is live, preview the difference from an updated `main`, and then
write it:

```sh
pnpm standard-site:sync --update <slug>
pnpm standard-site:sync --write --update <slug>
```

The preview lists the fields that differ, and the lines of text that would be
removed and added. Repeat `--update` to select more than one post. Only the
named records are written: nothing is created, and no post file changes. An
update keeps fields that do not come from the post, such as a cover image. It
refuses a record whose `path` differs from the post, which the preview shows as
`path mismatch`.

### Validation and inspection

Run the complete local pre-deploy validation with:

```sh
pnpm standard-site:validate
```

This command builds the site and checks:

- every rendered HTML page, excluding redirects, includes the configured
  publication discovery link;
- `/.well-known/site.standard.publication` contains the configured publication
  AT-URI;
- every post with `standardSite.documentAtUri` emits exactly one matching
  `site.standard.document` link on its rendered page; and
- no built document link exists without matching post metadata.

The command is local, read-only, and does not load AT Protocol credentials.

Use `pnpm standard-site:generate` for an offline create/update/skip plan. Use
`pnpm standard-site:sync` when an authenticated, read-only check of the remote
records and their content identifiers is required. Only the explicit
`--write` mode performs remote writes.

After deployment:

1. Confirm
   [`/.well-known/site.standard.publication`](https://schalkneethling.com/.well-known/site.standard.publication)
   returns the configured publication AT-URI.
2. Paste a published post URL into the
   [Standard.site Validator](https://site-validator.fly.dev/).
3. Run `pnpm standard-site:sync` and confirm the publication and configured
   documents report `status: "found"` with content identifiers.

## 👀 Want to learn more?

Feel free to check [our documentation](https://docs.astro.build) or jump into our [Discord server](https://astro.build/chat).
