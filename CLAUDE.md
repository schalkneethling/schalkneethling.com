# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Pull Request Scope

Before scoping an issue or task, starting a new piece of work, or expanding an
implementation beyond its original acceptance criteria, read [PR.md](PR.md).
Use it to keep changes coherent and comfortably reviewable.

## Writing Posts

Before you draft or revise a post, use the `schalk-tech-blog-writer` skill.
It is the author's voice guide, and it tells you to read the author's two or
three most recent posts and calibrate to them. Without the skill, read the
two or three newest posts in `src/content/posts/` by `pubDate` before you
write.

The title and description belong to the author. Propose them, and do not
commit your own without asking.

## Publishing Posts

Drafts live in `src/content/drafts/` and are never built. When asked to
publish a draft, follow [docs/publishing-posts.md](docs/publishing-posts.md)
exactly: it defines the `pnpm post:publish` and `pnpm post:verify` commands
and the guardrails for merging.

Move a post to `src/content/posts/` only when every review round is finished
and the owner says publish. A revert commit on a post PR means this rule was
broken. Publish from a branch named `post-<slug>` unless the environment
assigns a branch, as the publishing doc says.

## Peek (link preview cards)

Posts show a preview card when a reader hovers or focuses a link. Read
[docs/peek.md](docs/peek.md) before changing the Peek plugin, the preview
card, or the refresh script, and before answering why a link has no preview.

## Development Commands

| Command | Description |
|---------|-------------|
| `npm run dev` | Start local dev server at localhost:4321 |
| `npm run build` | Build production site to ./dist/ |
| `npm run preview` | Preview build locally before deploying |
| `npx playwright test` | Run Playwright browser specs; accessibility-focused specs use axe-core |

## Project Architecture

This is an Astro-based personal blog and website with the following key architectural elements:

### Framework & Build

- **Astro 5.x** with MDX integration for content authoring
- TypeScript configuration with strict type checking
- Static site generation targeting production deployment

### Content Management

- **Content Collections**: Blog posts defined in `src/content/posts/` with schema validation
- **Frontmatter Schema**: Posts require title, pubDate, description, author, tags (defined in `src/content/config.ts`)
- **Mixed Content Types**: `.md` and `.mdx` files supported for posts

### Component Architecture

- **Layouts**: `BaseLayout.astro` (main site wrapper), `MarkdownPostLayout.astro` (blog posts)
- **Modular Components**: Organized by feature areas:
  - `Header/` - Navigation, hamburger menu, theme toggle
  - `Home/` - Homepage-specific components (hero, featured content, collective)
  - `Now/` - "Now" page components for current activities
- **Reusable Components**: Picture, Video, Tags, Social, Posts listing

### Styling System

- **Custom CSS Framework**: "Minimalist" design system in `src/styles/minimalist/` - DO NOT EDIT
- **Atomic Design**: Components split into atoms (buttons, forms, typography), utilities, and tokens
- **Design Tokens**: Centralized in `design-tokens/` and processed via Terrazzo config
- **Global Styles**: Combined in `src/styles/global.css`

### Testing & Quality

- **Unit Tests**: `tests/**/*.test.ts` files use Vitest. Pure utilities and other
  non-browser behavior must not be forced into Playwright or axe-core tests.
- **Browser Tests**: `tests/**/*.spec.ts` files use Playwright. Playwright is
  currently configured to run on Chromium only.
- **Accessibility Tests**: Accessibility-focused Playwright specs use the
  custom axe-core fixture in `tests/fixtures/axe-test-fixture.ts`.
  `@schalkneethling/axe-aggregate-reporter` aggregates their results.
- **Test Selection**: Choose the test runner according to the behavior under
  test. Playwright and axe-core are not required for unit-level data, schema,
  parsing, or utility tests.

### Code Clarity

- Prefer named predicates and intermediate validation results over dense
  compound conditions when they make control flow easier to read and reason
  about.

### Key Patterns

- **Dynamic Routes**: `[...slug].astro` for blog post routing, `[tag].astro` for tag pages
- **RSS Generation**: Automated feed generation in `rss.xml.js`
- **Asset Management**: Static assets in `public/`, organized by content type
- **Content Validation**: Zod schemas ensure content structure consistency

The site emphasizes accessibility, performance, and maintainable content authoring workflows.
