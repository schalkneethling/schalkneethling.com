import path from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  EMPTY_PEEK_CACHE,
  PEEK_IMAGE_DIRECTORY,
  parsePeekCache,
  type PeekCache,
} from "./peekCache.ts";
import { fingerprint, loadPostSummaries, type PostSummaries } from "./peekPostSummaries.ts";
import { PEEK_CARD_ID, peekDataKey, type PeekPreview, type PeekPreviews } from "./peekPreview.ts";

/** The name this site gives itself in its own Open Graph tags. */
const SITE_NAME = "Scripting on Caffeine";
const POST_EXTENSION_PATTERN = /\.mdx?$/u;

export type PeekSources = {
  /** The production address of the site, such as `https://schalkneethling.com/`. */
  readonly siteUrl: string;
  readonly posts: PostSummaries;
  /** The cached metadata of the external pages that posts link to. */
  readonly cache: PeekCache;
};

export type PeekPluginOptions = {
  readonly siteUrl: string;
  readonly postsDirectory: string;
  /** The cache file written by `pnpm refresh:peek`. A missing file means no external previews. */
  readonly cachePath: string;
  readonly now?: Date;
};

type ResolvedPreview = {
  readonly key: string;
  readonly preview: PeekPreview;
};

/** The parts of the Markdown processor's plugin context that this plugin uses. */
type PluginContext = {
  readonly fileURL: URL | undefined;
  readonly data: { astro?: { frontmatter: Record<string, unknown> } };
  setProperty(node: unknown, key: string, value: unknown): void;
  setAttribute(node: unknown, name: string, value: unknown): void;
};

type HtmlAnchor = {
  readonly properties?: Readonly<Record<string, unknown>>;
};

type JsxAnchor = {
  readonly attributes: readonly { readonly type: string; readonly name?: string; readonly value?: unknown }[];
};

function withoutWww(hostname: string) {
  return hostname.replace(/^www\./u, "");
}

/**
 * Builds the preview of an external page from its cache entry. A page has a
 * preview only when it loaded on the last check and has a title. A page that
 * does not name its site is labelled with its host name, so the card always
 * says where the link leads.
 */
function externalPreview(url: URL, key: string, cache: PeekCache): PeekPreview | undefined {
  const entry = cache.links[key];
  const hasPreview = entry?.status === "ok" && entry.title !== undefined;

  if (!hasPreview) {
    return undefined;
  }

  return {
    title: entry.title,
    ...(entry.description && { description: entry.description }),
    siteName: entry.siteName ?? withoutWww(url.hostname),
    ...(entry.image && {
      image: {
        src: `/${PEEK_IMAGE_DIRECTORY}/${entry.image.file}`,
        width: entry.image.width,
        height: entry.image.height,
      },
    }),
  };
}

/** Reads the cache file, treating a missing file as an empty cache. */
export function loadPeekCache(cachePath: string): PeekCache {
  try {
    return parsePeekCache(readFileSync(cachePath, "utf8"));
  } catch (error) {
    const isMissingFile = error instanceof Error && "code" in error && error.code === "ENOENT";

    if (isMissingFile) {
      return EMPTY_PEEK_CACHE;
    }

    throw error;
  }
}

/**
 * Finds the preview for a link, or returns `undefined` when the link has none.
 * A link has no preview when it is not a web address, when it points at the
 * post it is in, or when nothing is known about its target.
 *
 * @param href The link's address as written in the post.
 * @param postPath The path of the post that contains the link, such as `/posts/my-post`.
 */
export function resolvePreview(
  href: string,
  postPath: string,
  sources: PeekSources,
): ResolvedPreview | undefined {
  const site = new URL(sources.siteUrl);
  let url: URL;

  try {
    // The post is served with a trailing slash, which is what a relative address resolves against.
    url = new URL(href, new URL(`${postPath}/`, site));
  } catch {
    return undefined;
  }

  const isWebUrl = url.protocol === "https:" || url.protocol === "http:";

  if (!isWebUrl) {
    return undefined;
  }

  const key = peekDataKey(url, [site.origin]);
  const isSiteLink = url.origin === site.origin;
  const pointsAtItsOwnPost = isSiteLink && key === postPath;

  if (pointsAtItsOwnPost) {
    return undefined;
  }

  if (!isSiteLink) {
    const preview = externalPreview(url, key, sources.cache);

    return preview ? { key, preview } : undefined;
  }

  const post = sources.posts.get(key);

  return post
    ? { key, preview: { title: post.title, description: post.description, siteName: SITE_NAME } }
    : undefined;
}

/**
 * Creates the Markdown processor plugin that gives a post's links their
 * previews. For each link with a preview it does two things:
 *
 * 1. It adds `interestfor="peek-card"` to the link, which tells the browser to
 *    open the preview card when the reader hovers or focuses the link.
 * 2. It adds the preview to `peek` in the post's frontmatter, which the
 *    `/peek/<post>.json` endpoint serves to the card.
 *
 * A link without a preview is left untouched. Documents outside
 * `postsDirectory` are left untouched too.
 *
 * Astro caches rendered Markdown between builds and only renders a post again
 * when the post or Astro's configuration changes. The plugin's `name` carries a
 * fingerprint of everything the previews are built from, so a change to that
 * data changes the configuration and clears the cache. In `astro dev` the
 * fingerprint is computed once, when the server starts.
 */
export function createPeekPlugin({ siteUrl, postsDirectory, cachePath, now }: PeekPluginOptions) {
  const sources: PeekSources = {
    siteUrl,
    posts: loadPostSummaries(postsDirectory, now),
    cache: loadPeekCache(cachePath),
  };
  const postsRoot = path.resolve(postsDirectory);

  function postPathOf(fileURL: URL | undefined) {
    if (!fileURL) {
      return undefined;
    }

    const filePath = fileURLToPath(fileURL);
    const isPost = path.dirname(filePath) === postsRoot && POST_EXTENSION_PATTERN.test(filePath);

    return isPost
      ? `/posts/${path.basename(filePath).replace(POST_EXTENSION_PATTERN, "").toLowerCase()}`
      : undefined;
  }

  /** Records the link's preview and reports whether it has one. */
  function recordPreview(href: unknown, ctx: PluginContext) {
    const postPath = postPathOf(ctx.fileURL);
    const frontmatter = ctx.data.astro?.frontmatter;

    if (typeof href !== "string" || !postPath || !frontmatter) {
      return false;
    }

    const resolved = resolvePreview(href, postPath, sources);

    if (!resolved) {
      return false;
    }

    const previews = (frontmatter.peek ?? {}) as PeekPreviews;

    frontmatter.peek = { ...previews, [resolved.key]: resolved.preview };
    return true;
  }

  /** Handles `<a>` written as JSX in an MDX file, which the processor keeps as a JSX node. */
  function visitJsxAnchor(node: JsxAnchor, ctx: PluginContext) {
    const href = node.attributes.find(
      (attribute) => attribute.type === "mdxJsxAttribute" && attribute.name === "href",
    );

    if (recordPreview(href?.value, ctx)) {
      ctx.setAttribute(node, "interestfor", PEEK_CARD_ID);
    }
  }

  return {
    name: `peek:${fingerprint(sources.siteUrl, sources.posts, sources.cache.links)}`,
    element: {
      filter: ["a"],
      visit(node: HtmlAnchor, ctx: PluginContext) {
        if (recordPreview(node.properties?.href, ctx)) {
          ctx.setProperty(node, "interestfor", PEEK_CARD_ID);
        }
      },
    },
    mdxJsxTextElement: { filter: ["a"], visit: visitJsxAnchor },
    mdxJsxFlowElement: { filter: ["a"], visit: visitJsxAnchor },
  };
}
