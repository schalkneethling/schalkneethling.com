import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import {
  EMPTY_PEEK_CACHE,
  classifyLinkCheck,
  deadLinkReason,
  keptLinkReason,
  formatRefreshReport,
  parsePeekCache,
  resolveCacheEntry,
  serializePeekCache,
  type DeadLink,
  type ImageSummary,
  type LinkCheck,
  type PeekCache,
  type PeekCacheEntry,
  type PeekImage,
  type PeekLinkStatus,
  type RefreshSummary,
} from "../src/lib/peekCache.ts";
import { PEEK_IMAGE_DIRECTORY, needsImage, processImage } from "../src/lib/peekImages.ts";
import {
  extractLinkHrefs,
  isFetchableExternalLink,
  peekLinkKey,
  type PostFormat,
} from "../src/lib/peekLinks.ts";

const SITE_URL = "https://schalkneethling.com/";
const DEFAULT_POSTS_DIRECTORY = "src/content/posts";
const DEFAULT_CACHE_PATH = "src/data/peek-cache/links.json";
const DEFAULT_IMAGES_DIRECTORY = `public/${PEEK_IMAGE_DIRECTORY}`;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_HTML_BYTES = 512 * 1024;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
/** Matches the files this script writes, so pruning never deletes anything else. */
const STORED_IMAGE_PATTERN = /^[0-9a-f]{16}\.avif$/u;
const CONCURRENT_HOSTS = 8;
const DELAY_BETWEEN_REQUESTS_TO_ONE_HOST_MS = 250;
const USER_AGENT = "schalkneethling.com link preview refresh (+https://schalkneethling.com/)";

const USAGE = `Usage: pnpm refresh:peek [--dry-run] [--only-new] [--limit N] [--refresh-images] [--report FILE]

Fetches the pages that posts link to and stores their preview metadata in
${DEFAULT_CACHE_PATH} and their preview images in ${DEFAULT_IMAGES_DIRECTORY}.

  --dry-run         Check the links and print the report without writing anything.
  --only-new        Check only links that have no cache entry yet.
  --limit N         Check at most N links.
  --refresh-images  Download every preview image again, not only the missing ones.
  --report FILE     Also write the Markdown report to FILE.`;

export type RefreshOptions = {
  readonly postsDirectory?: string;
  readonly cachePath?: string;
  readonly imagesDirectory?: string;
  readonly fetch?: typeof globalThis.fetch;
  readonly now?: Date;
  readonly dryRun?: boolean;
  readonly onlyNew?: boolean;
  readonly refreshImages?: boolean;
  readonly limit?: number;
  readonly delayMs?: number;
};

function postFormat(filename: string): PostFormat | undefined {
  if (filename.endsWith(".mdx")) {
    return "mdx";
  }

  return filename.endsWith(".md") ? "md" : undefined;
}

/** Maps each external link in the posts to the post files that contain it. */
export async function collectPostLinks(postsDirectory: string) {
  const filenames = (await readdir(postsDirectory)).sort((a, b) => a.localeCompare(b));
  const postsByLink = new Map<string, string[]>();

  for (const filename of filenames) {
    const format = postFormat(filename);

    if (!format) {
      continue;
    }

    const source = await readFile(path.join(postsDirectory, filename), "utf8");
    const linkKeys = new Set(
      extractLinkHrefs(source, format)
        .map((href) => peekLinkKey(href, SITE_URL))
        .filter((linkKey) => linkKey !== undefined)
        .filter((linkKey) => isFetchableExternalLink(linkKey, SITE_URL)),
    );

    for (const linkKey of linkKeys) {
      postsByLink.set(linkKey, [...(postsByLink.get(linkKey) ?? []), filename]);
    }
  }

  return postsByLink;
}

async function readCache(cachePath: string): Promise<PeekCache> {
  try {
    return parsePeekCache(await readFile(cachePath, "utf8"));
  } catch (error) {
    const isMissingFile = error instanceof Error && "code" in error && error.code === "ENOENT";

    if (isMissingFile) {
      return EMPTY_PEEK_CACHE;
    }

    throw error;
  }
}

/** Reads at most `MAX_HTML_BYTES` of a response, which is enough to cover the `<head>`. */
async function readCappedText(response: Response) {
  if (!response.body) {
    return "";
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytesRead = 0;

  while (bytesRead < MAX_HTML_BYTES) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    bytesRead += value.byteLength;
    text += decoder.decode(value, { stream: true });
  }

  await reader.cancel();
  return text + decoder.decode();
}

/** Reads a whole response body, or returns `undefined` once it exceeds `MAX_IMAGE_BYTES`. */
async function readBytesUpToLimit(response: Response) {
  if (!response.body) {
    return undefined;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytesRead = 0;

  for (;;) {
    const { done, value } = await reader.read();

    if (done) {
      return Buffer.concat(chunks);
    }

    bytesRead += value.byteLength;

    if (bytesRead > MAX_IMAGE_BYTES) {
      await reader.cancel();
      return undefined;
    }

    chunks.push(value);
  }
}

/** Downloads an image, or returns `undefined` when the response is not a usable image. */
async function downloadImage(url: string, fetchImpl: typeof globalThis.fetch) {
  try {
    const response = await fetchImpl(url, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { accept: "image/*", "user-agent": USER_AGENT },
    });
    const isImage = response.headers.get("content-type")?.startsWith("image/") ?? false;

    if (!response.ok || !isImage) {
      await response.body?.cancel();
      return undefined;
    }

    return await readBytesUpToLimit(response);
  } catch {
    return undefined;
  }
}

function errorDetails(error: unknown) {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  const code =
    cause instanceof Error && "code" in cause && typeof cause.code === "string"
      ? cause.code
      : undefined;

  return {
    error: cause instanceof Error ? cause.message : String(cause),
    ...(code && { errorCode: code }),
  };
}

export async function checkLink(url: string, fetchImpl: typeof globalThis.fetch): Promise<LinkCheck> {
  try {
    const response = await fetchImpl(url, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { accept: "text/html,application/xhtml+xml", "user-agent": USER_AGENT },
    });
    const isHtml = response.headers.get("content-type")?.includes("html") ?? false;
    const shouldReadBody = response.ok && isHtml;
    const html = shouldReadBody ? await readCappedText(response) : undefined;

    if (!shouldReadBody) {
      await response.body?.cancel();
    }

    return {
      url,
      httpStatus: response.status,
      finalUrl: response.url || url,
      ...(html !== undefined && { html }),
    };
  } catch (error) {
    return { url, ...errorDetails(error) };
  }
}

function groupByHost(urls: readonly string[]) {
  const urlsByHost = new Map<string, string[]>();

  for (const url of urls) {
    const { host } = new URL(url);
    urlsByHost.set(host, [...(urlsByHost.get(host) ?? []), url]);
  }

  return [...urlsByHost.values()];
}

function wait(milliseconds: number) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/**
 * Runs `task` for every address. Requests to one host run one after another
 * with a pause between them, so a host with hundreds of addresses is not
 * flooded, while up to `CONCURRENT_HOSTS` different hosts are handled at the
 * same time.
 */
async function runPerHost<TResult>(
  urls: readonly string[],
  task: (url: string) => Promise<TResult>,
  delayMs: number,
) {
  const hostQueues = groupByHost(urls);
  const results: TResult[] = [];

  async function worker() {
    for (let queue = hostQueues.shift(); queue; queue = hostQueues.shift()) {
      for (const [index, url] of queue.entries()) {
        if (index > 0 && delayMs > 0) {
          await wait(delayMs);
        }

        results.push(await task(url));
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENT_HOSTS }, worker));
  return results;
}

type ImageOptions = {
  readonly imagesDirectory: string;
  readonly fetchImpl: typeof globalThis.fetch;
  readonly refreshImages: boolean;
  readonly dryRun: boolean;
  readonly delayMs: number;
};

/**
 * Downloads and stores the preview image of every link that needs one, and
 * records it on the link's entry. Links whose pages name the same image
 * address share one download.
 */
async function storeImages(links: Record<string, PeekCacheEntry>, options: ImageOptions) {
  const { imagesDirectory, fetchImpl, refreshImages, dryRun, delayMs } = options;
  const linksByImageUrl = new Map<string, string[]>();

  for (const [link, entry] of Object.entries(links)) {
    if (entry.imageUrl && needsImage(entry, refreshImages)) {
      linksByImageUrl.set(entry.imageUrl, [...(linksByImageUrl.get(entry.imageUrl) ?? []), link]);
    }
  }

  if (!dryRun && linksByImageUrl.size > 0) {
    await mkdir(imagesDirectory, { recursive: true });
  }

  const storeImage = async (imageUrl: string): Promise<[string, PeekImage | undefined]> => {
    const sourceBytes = await downloadImage(imageUrl, fetchImpl);

    if (!sourceBytes) {
      return [imageUrl, undefined];
    }

    try {
      const { image, data } = await processImage(sourceBytes);

      if (!dryRun) {
        await writeFile(path.join(imagesDirectory, image.file), data);
      }

      return [imageUrl, image];
    } catch {
      // The download was not an image that can be decoded.
      return [imageUrl, undefined];
    }
  };

  const stored = await runPerHost([...linksByImageUrl.keys()], storeImage, delayMs);
  let failed = 0;

  for (const [imageUrl, image] of stored) {
    if (!image) {
      failed += 1;
      continue;
    }

    for (const link of linksByImageUrl.get(imageUrl) ?? []) {
      links[link] = { ...links[link], image };
    }
  }

  return { stored: stored.length - failed, failed };
}

/** Deletes stored image files that no entry refers to, and returns how many there were. */
async function removeUnusedImages(
  links: Record<string, PeekCacheEntry>,
  imagesDirectory: string,
  dryRun: boolean,
) {
  const usedFiles = new Set(Object.values(links).map((entry) => entry.image?.file));
  let filenames: string[];

  try {
    filenames = await readdir(imagesDirectory);
  } catch {
    return 0;
  }

  const unusedFiles = filenames.filter(
    (filename) => STORED_IMAGE_PATTERN.test(filename) && !usedFiles.has(filename),
  );

  if (!dryRun) {
    await Promise.all(unusedFiles.map((filename) => rm(path.join(imagesDirectory, filename))));
  }

  return unusedFiles.length;
}

export async function refreshPeekCache({
  postsDirectory = DEFAULT_POSTS_DIRECTORY,
  cachePath = DEFAULT_CACHE_PATH,
  imagesDirectory = DEFAULT_IMAGES_DIRECTORY,
  fetch: fetchImpl = globalThis.fetch,
  now = new Date(),
  dryRun = false,
  onlyNew = false,
  refreshImages = false,
  limit = Number.POSITIVE_INFINITY,
  delayMs = DELAY_BETWEEN_REQUESTS_TO_ONE_HOST_MS,
}: RefreshOptions = {}): Promise<RefreshSummary> {
  const postsByLink = await collectPostLinks(postsDirectory);
  const previousCache = await readCache(cachePath);
  const allLinks = [...postsByLink.keys()];
  const candidates = onlyNew
    ? allLinks.filter((link) => previousCache.links[link] === undefined)
    : allLinks;
  const checks = await runPerHost(
    candidates.slice(0, limit),
    (url) => checkLink(url, fetchImpl),
    delayMs,
  );
  const checkByLink = new Map(checks.map((check) => [check.url, check]));

  const counts: Record<PeekLinkStatus, number> = { ok: 0, dead: 0, blocked: 0, unreachable: 0 };
  const deadLinks: DeadLink[] = [];
  const keptLinks: DeadLink[] = [];
  const links: Record<string, PeekCacheEntry> = {};

  // Iterating the links found in posts, not the previous cache, drops the
  // entry of a link that no post contains any more.
  for (const link of allLinks) {
    const previous = previousCache.links[link];
    const check = checkByLink.get(link);

    if (!check) {
      if (previous) {
        links[link] = previous;
      }

      continue;
    }

    const status = classifyLinkCheck(check);
    counts[status] += 1;
    links[link] = resolveCacheEntry(previous, check);

    const posts = postsByLink.get(link) ?? [];
    const keptPreviousPreview = status !== "ok" && links[link]?.status === "ok";

    if (status === "dead") {
      deadLinks.push({ url: link, reason: deadLinkReason(check), posts });
    }

    if (keptPreviousPreview) {
      keptLinks.push({ url: link, reason: keptLinkReason(check), posts });
    }
  }

  const imageCounts = await storeImages(links, {
    imagesDirectory,
    fetchImpl,
    refreshImages,
    dryRun,
    delayMs,
  });
  const images: ImageSummary = {
    ...imageCounts,
    removed: await removeUnusedImages(links, imagesDirectory, dryRun),
  };

  // A refresh that changes no entry leaves the file alone, so the scheduled
  // workflow does not open a pull request that only moves the timestamp.
  const withoutTimestamp = (entries: PeekCache["links"]) =>
    serializePeekCache({ refreshedAt: "", links: entries });
  const entriesChanged = withoutTimestamp(links) !== withoutTimestamp(previousCache.links);

  if (!dryRun && entriesChanged) {
    await mkdir(path.dirname(cachePath), { recursive: true });
    await writeFile(cachePath, serializePeekCache({ refreshedAt: now.toISOString(), links }));
  }

  return {
    total: allLinks.length,
    checked: checks.length,
    counts,
    deadLinks: deadLinks.sort((a, b) => a.url.localeCompare(b.url)),
    keptLinks: keptLinks.sort((a, b) => a.url.localeCompare(b.url)),
    images,
  };
}

async function runCli() {
  const { values } = parseArgs({
    options: {
      "dry-run": { type: "boolean", default: false },
      "only-new": { type: "boolean", default: false },
      "refresh-images": { type: "boolean", default: false },
      limit: { type: "string" },
      report: { type: "string" },
      help: { type: "boolean", default: false },
    },
  });

  if (values.help) {
    console.log(USAGE);
    return;
  }

  const limit = values.limit === undefined ? undefined : Number(values.limit);
  const isValidLimit = limit === undefined || (Number.isInteger(limit) && limit > 0);

  if (!isValidLimit) {
    console.error(`--limit must be a positive whole number, received "${values.limit}".\n\n${USAGE}`);
    process.exitCode = 1;
    return;
  }

  const summary = await refreshPeekCache({
    dryRun: values["dry-run"],
    onlyNew: values["only-new"],
    refreshImages: values["refresh-images"],
    ...(limit !== undefined && { limit }),
  });
  const report = formatRefreshReport(summary);

  console.log(report);

  if (values["dry-run"]) {
    console.log("Dry run: nothing was written.");
  }

  if (values.report) {
    await writeFile(values.report, report);
  }
}

const wasRunDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (wasRunDirectly) {
  await runCli();
}
