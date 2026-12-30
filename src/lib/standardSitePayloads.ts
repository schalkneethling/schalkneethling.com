import type { StandardSitePublicationConfig } from "./standardSite";
import { extractStandardSiteText } from "./standardSiteText.ts";

export interface StandardSitePost {
  readonly id: string;
  readonly filePath?: string;
  readonly body?: string;
  readonly data: {
    readonly title: string;
    readonly description: string;
    readonly pubDate: Date;
    readonly tags: readonly string[];
    readonly canonical?: string;
    readonly standardSite?: {
      readonly publish: boolean;
      readonly documentAtUri?: string;
    };
  };
}

export type StandardSiteDocumentPayload = {
  readonly $type: "site.standard.document";
  readonly site: string;
  readonly path: string;
  readonly title: string;
  readonly description: string;
  readonly publishedAt: string;
  readonly tags: readonly string[];
  readonly textContent?: string;
};

function getEligibleDocumentUrl(post: StandardSitePost, siteOrigin: string) {
  const documentUrl = post.data.canonical
    ? new URL(post.data.canonical)
    : new URL(`/posts/${post.id}/`, siteOrigin);

  return documentUrl.origin === siteOrigin ? documentUrl : undefined;
}

export function createPublicationPayload(
  config: StandardSitePublicationConfig,
) {
  return config.record;
}

function extractPostText(post: StandardSitePost) {
  if (!post.body) {
    return undefined;
  }

  try {
    return extractStandardSiteText(post.body);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const { line, column } = error as { line?: number; column?: number };
    const position =
      line && column ? ` at line ${line}, column ${column} of its body` : "";

    throw new Error(
      `Could not extract text from post "${post.id}"${position}: ${reason}. ` +
        "If that line is a table row, a pipe inside braces splits the cell. " +
        "Write literal text as `\\{a \\| b\\}` or as `{a \\| b}` in backticks, " +
        "and move a JavaScript expression that needs a pipe out of the table.",
      { cause: error },
    );
  }
}

export function createDocumentPayloads(
  posts: readonly StandardSitePost[],
  config: StandardSitePublicationConfig,
): StandardSiteDocumentPayload[] {
  const site = config.identity.publicationAtUri ?? config.record.url;
  const siteOrigin = new URL(config.record.url).origin;

  return posts
    .toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .flatMap((post) => {
      if (post.data.standardSite?.publish !== true) {
        return [];
      }

      const documentUrl = getEligibleDocumentUrl(post, siteOrigin);

      if (!documentUrl) {
        return [];
      }

      const textContent = extractPostText(post);

      return [
        {
          $type: "site.standard.document",
          site,
          path: `${documentUrl.pathname}${documentUrl.search}${documentUrl.hash}`,
          title: post.data.title,
          description: post.data.description,
          publishedAt: post.data.pubDate.toISOString(),
          tags: [...post.data.tags],
          ...(textContent ? { textContent } : {}),
        },
      ];
    });
}
