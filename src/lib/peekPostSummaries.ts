import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { parse } from "yaml";

import { isPublishedPost } from "./postFilters.ts";

export type PostSummary = {
  readonly title: string;
  readonly description: string;
};

/** Post summaries keyed by the post's path on the site, such as `/posts/my-post`. */
export type PostSummaries = ReadonlyMap<string, PostSummary>;

const FRONTMATTER_PATTERN = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u;
const POST_EXTENSION_PATTERN = /\.mdx?$/u;

function readSummary(source: string, now: Date): PostSummary | undefined {
  const frontmatter = FRONTMATTER_PATTERN.exec(source);
  const data: unknown = frontmatter ? parse(frontmatter[1]) : undefined;

  if (!data || typeof data !== "object") {
    return undefined;
  }

  const { title, description, pubDate } = data as Record<string, unknown>;
  const hasText = typeof title === "string" && typeof description === "string";
  const publishedOn = new Date(String(pubDate));
  const hasValidDate = !Number.isNaN(publishedOn.getTime());

  if (!hasText || !hasValidDate || !isPublishedPost({ data: { pubDate: publishedOn } }, now)) {
    return undefined;
  }

  return { title, description };
}

/**
 * Reads the title and description of every published post straight from the
 * post files. The Markdown plugin needs them while Astro's configuration
 * loads, which is before the content collection exists.
 *
 * The path is built the way the `posts` collection builds a post's `id`: the
 * file name without its extension, in lower case.
 */
export function loadPostSummaries(postsDirectory: string, now = new Date()): PostSummaries {
  const summaries = new Map<string, PostSummary>();
  const filenames = readdirSync(postsDirectory)
    .filter((filename) => POST_EXTENSION_PATTERN.test(filename))
    .sort((a, b) => a.localeCompare(b));

  for (const filename of filenames) {
    const summary = readSummary(readFileSync(path.join(postsDirectory, filename), "utf8"), now);

    if (summary) {
      const id = filename.replace(POST_EXTENSION_PATTERN, "").toLowerCase();
      summaries.set(`/posts/${id}`, summary);
    }
  }

  return summaries;
}

/** A short fingerprint that changes whenever any value passed in changes. */
export function fingerprint(...values: readonly unknown[]) {
  const hash = createHash("sha256");

  for (const value of values) {
    hash.update(JSON.stringify(value instanceof Map ? [...value] : value));
  }

  return hash.digest("hex").slice(0, 12);
}
