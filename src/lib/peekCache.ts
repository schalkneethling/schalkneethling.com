import { extractPeekMetadata, type PeekMetadata } from "./peekMetadata.ts";

/**
 * How a link answered the last time the refresh script reached a verdict:
 *
 * - `ok`: the page loaded.
 * - `dead`: the page is gone (HTTP 404 or 410, or the host no longer resolves).
 * - `blocked`: the server answered but refused or failed, for example HTTP 403
 *   from a site that turns away automated requests.
 * - `unreachable`: no answer arrived, for example because of a timeout.
 */
export type PeekLinkStatus = "ok" | "dead" | "blocked" | "unreachable";

/** The folder, inside `public/`, that preview images are written to and served from. */
export const PEEK_IMAGE_DIRECTORY = "peek-images";

/** A resized copy of a page's preview image, stored in `public/peek-images/`. */
export type PeekImage = {
  readonly file: string;
  readonly width: number;
  readonly height: number;
};

export type PeekCacheEntry = PeekMetadata & {
  readonly status: PeekLinkStatus;
  readonly httpStatus?: number;
  /**
   * Added by the refresh script after it downloads the image that `imageUrl`
   * names. `imageUrl` is the address the page gave on the last successful
   * check, which can be newer than the address this file was made from.
   */
  readonly image?: PeekImage;
};

export type PeekCache = {
  readonly refreshedAt: string;
  readonly links: Readonly<Record<string, PeekCacheEntry>>;
};

/** The outcome of requesting one link. */
export type LinkCheck = {
  readonly url: string;
  /** Absent when no response arrived. */
  readonly httpStatus?: number;
  /** The address after redirects, used to resolve a relative image address. */
  readonly finalUrl?: string;
  /** The response body, present only for an HTML response. */
  readonly html?: string;
  /** The error's code when the request failed, such as `ENOTFOUND`. */
  readonly errorCode?: string;
  readonly error?: string;
};

export type DeadLink = {
  readonly url: string;
  readonly reason: string;
  readonly posts: readonly string[];
};

export type ImageSummary = {
  /** Images downloaded, resized, and stored in this run. */
  readonly stored: number;
  /** Images that could not be downloaded or decoded. They are tried again on the next run. */
  readonly failed: number;
  /** Stored files deleted because no link uses them any more. */
  readonly removed: number;
};

export type RefreshSummary = {
  readonly total: number;
  readonly checked: number;
  readonly counts: Readonly<Record<PeekLinkStatus, number>>;
  readonly deadLinks: readonly DeadLink[];
  /**
   * Links that did not load this time but keep the preview from an earlier
   * refresh. One that appears here month after month is probably broken.
   */
  readonly keptLinks: readonly DeadLink[];
  readonly images: ImageSummary;
};

const GONE_HTTP_STATUSES = new Set([404, 410]);
const UNRESOLVED_HOST_ERROR_CODE = "ENOTFOUND";

export const EMPTY_PEEK_CACHE: PeekCache = { refreshedAt: "", links: {} };

export function classifyLinkCheck(check: LinkCheck): PeekLinkStatus {
  if (check.httpStatus === undefined) {
    return check.errorCode === UNRESOLVED_HOST_ERROR_CODE ? "dead" : "unreachable";
  }

  if (GONE_HTTP_STATUSES.has(check.httpStatus)) {
    return "dead";
  }

  const isSuccess = check.httpStatus >= 200 && check.httpStatus < 300;
  return isSuccess ? "ok" : "blocked";
}

/**
 * Decides what the cache stores for a link after a check.
 *
 * A `blocked` or `unreachable` check says nothing about the page itself, so a
 * previous `ok` entry is kept: one bad day on the other server should not
 * remove a working preview. A `dead` check always replaces the entry, which
 * removes the preview for a page that no longer exists.
 */
export function resolveCacheEntry(
  previous: PeekCacheEntry | undefined,
  check: LinkCheck,
): PeekCacheEntry {
  const status = classifyLinkCheck(check);
  const httpStatus = check.httpStatus === undefined ? {} : { httpStatus: check.httpStatus };

  if (status === "ok") {
    const metadata = check.html
      ? extractPeekMetadata(check.html, check.finalUrl ?? check.url)
      : {};

    // A page that no longer names a preview image loses the stored one too.
    const keptImage = metadata.imageUrl && previous?.image ? { image: previous.image } : {};

    return { status, ...httpStatus, ...metadata, ...keptImage };
  }

  const saysNothingAboutThePage = status === "blocked" || status === "unreachable";

  if (saysNothingAboutThePage && previous?.status === "ok") {
    return previous;
  }

  return { status, ...httpStatus };
}

export function deadLinkReason(check: LinkCheck) {
  return check.httpStatus === undefined
    ? "The host name does not resolve"
    : `HTTP ${check.httpStatus}`;
}

export function keptLinkReason(check: LinkCheck) {
  return check.httpStatus === undefined ? "No response" : `HTTP ${check.httpStatus}`;
}

export function parsePeekCache(json: string): PeekCache {
  const parsed = JSON.parse(json) as Partial<PeekCache>;

  return {
    refreshedAt: parsed.refreshedAt ?? "",
    links: parsed.links ?? {},
  };
}

/**
 * Serializes the cache with its links sorted by address, so a refresh that
 * changes a few links produces a diff of only those links.
 */
export function serializePeekCache(cache: PeekCache) {
  const sortedLinks = Object.fromEntries(
    Object.entries(cache.links).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );

  return `${JSON.stringify({ refreshedAt: cache.refreshedAt, links: sortedLinks }, null, 2)}\n`;
}

/** Formats the refresh outcome as Markdown, for the terminal and a pull request body. */
export function formatRefreshReport(summary: RefreshSummary) {
  const { counts, deadLinks, keptLinks, images } = summary;
  const lines = [
    "## Peek cache refresh",
    "",
    `Checked ${summary.checked} of ${summary.total} links in posts.`,
    "",
    "| Result | Links |",
    "|---|---|",
    `| Loaded | ${counts.ok} |`,
    `| Dead | ${counts.dead} |`,
    `| Blocked by the server | ${counts.blocked} |`,
    `| No response | ${counts.unreachable} |`,
    "",
    "## Preview images",
    "",
    `Stored ${images.stored}, failed ${images.failed}, removed ${images.removed} that no link uses any more.`,
    "",
    "## Dead links",
    "",
  ];

  if (deadLinks.length === 0) {
    lines.push("None found.");
  }

  const listLinks = (links: readonly DeadLink[]) => {
    for (const link of links) {
      lines.push(`- <${link.url}> (${link.reason})`);
      lines.push(...link.posts.map((post) => `  - \`${post}\``));
    }
  };

  listLinks(deadLinks);

  if (keptLinks.length > 0) {
    lines.push(
      "",
      "## Previews kept without a fresh check",
      "",
      "These links did not load, so each keeps the preview from an earlier refresh.",
      "A link that is listed here every month is probably broken.",
      "",
    );
    listLinks(keptLinks);
  }

  return `${lines.join("\n")}\n`;
}
