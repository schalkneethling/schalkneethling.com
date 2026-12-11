import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";

import { collectPostLinks, refreshPeekCache } from "../scripts/refresh-peek-cache.ts";
import { parsePeekCache, serializePeekCache } from "../src/lib/peekCache";
import { imageFileName } from "../src/lib/peekImages";

const NOW = new Date("2026-12-01T00:00:00.000Z");
const tempWorkspaceRoots: string[] = [];

type FakeResponse =
  | {
      readonly status: number;
      readonly html?: string;
      readonly bytes?: Uint8Array;
      readonly contentType?: string;
    }
  | { readonly errorCode: string };

async function createWorkspace(posts: Record<string, string>) {
  const root = await mkdtemp(path.join(os.tmpdir(), "peek-cache-"));
  const postsDirectory = path.join(root, "posts");
  const cachePath = path.join(root, "cache", "links.json");
  const imagesDirectory = path.join(root, "images");

  tempWorkspaceRoots.push(root);
  await mkdir(postsDirectory, { recursive: true });

  for (const [filename, source] of Object.entries(posts)) {
    await writeFile(path.join(postsDirectory, filename), source);
  }

  return { postsDirectory, cachePath, imagesDirectory };
}

function fakeFetch(responses: Record<string, FakeResponse>) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    const response = responses[url];

    if (!response) {
      throw new Error(`Unexpected request to ${url}`);
    }

    if ("errorCode" in response) {
      throw new TypeError("fetch failed", {
        cause: Object.assign(new Error(response.errorCode), { code: response.errorCode }),
      });
    }

    const body = response.bytes ? new Uint8Array(response.bytes) : (response.html ?? "");

    return new Response(body, {
      status: response.status,
      headers: { "content-type": response.contentType ?? "text/html; charset=utf-8" },
    });
  });
}

function titled(title: string, imageUrl?: string) {
  const image = imageUrl ? `<meta property="og:image" content="${imageUrl}">` : "";

  return `<html><head><title>${title}</title>${image}</head></html>`;
}

/** A real PNG, so the refresh can decode and resize it. */
function png(width: number, height: number, color: string) {
  return sharp({ create: { width, height, channels: 3, background: color } }).png().toBuffer();
}

afterEach(async () => {
  await Promise.all(
    tempWorkspaceRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

describe("collectPostLinks", () => {
  it("maps each fetchable external link to the posts that contain it", async () => {
    const { postsDirectory } = await createWorkspace({
      "one.md": "[a](https://a.dev/page#top) [again](https://a.dev/page#end) [own](/posts/two/)",
      "two.mdx": `<a href="https://a.dev/page">a</a> [local](http://localhost:4321/)`,
      "notes.txt": "[ignored](https://ignored.dev/)",
    });

    expect(await collectPostLinks(postsDirectory)).toEqual(
      new Map([["https://a.dev/page", ["one.md", "two.mdx"]]]),
    );
  });
});

describe("refreshPeekCache", () => {
  it("writes an entry per link and reports dead links with their posts", async () => {
    const { postsDirectory, cachePath, imagesDirectory } = await createWorkspace({
      "one.md": "[ok](https://ok.dev/) [gone](https://gone.dev/) [nowhere](https://nowhere.dev/)",
      "two.md": "[gone](https://gone.dev/) [blocked](https://blocked.dev/) [pdf](https://ok.dev/file.pdf)",
    });
    const fetch = fakeFetch({
      "https://ok.dev/": { status: 200, html: titled("OK page") },
      "https://ok.dev/file.pdf": { status: 200, html: "%PDF", contentType: "application/pdf" },
      "https://gone.dev/": { status: 404 },
      "https://blocked.dev/": { status: 403 },
      "https://nowhere.dev/": { errorCode: "ENOTFOUND" },
    });

    const summary = await refreshPeekCache({
      postsDirectory,
      cachePath,
      imagesDirectory,
      fetch,
      now: NOW,
      delayMs: 0,
    });

    expect(summary).toEqual({
      total: 5,
      checked: 5,
      counts: { ok: 2, dead: 2, blocked: 1, unreachable: 0 },
      deadLinks: [
        { url: "https://gone.dev/", reason: "HTTP 404", posts: ["one.md", "two.md"] },
        {
          url: "https://nowhere.dev/",
          reason: "The host name does not resolve",
          posts: ["one.md"],
        },
      ],
      keptLinks: [],
      images: { stored: 0, failed: 0, removed: 0 },
    });
    expect(parsePeekCache(await readFile(cachePath, "utf8"))).toEqual({
      refreshedAt: NOW.toISOString(),
      links: {
        "https://blocked.dev/": { status: "blocked", httpStatus: 403 },
        "https://gone.dev/": { status: "dead", httpStatus: 404 },
        "https://nowhere.dev/": { status: "dead" },
        "https://ok.dev/": { status: "ok", httpStatus: 200, title: "OK page" },
        "https://ok.dev/file.pdf": { status: "ok", httpStatus: 200 },
      },
    });
  });

  it("keeps a working entry through a bad check and drops a link no post contains", async () => {
    const { postsDirectory, cachePath, imagesDirectory } = await createWorkspace({
      "one.md": "[flaky](https://flaky.dev/)",
    });

    await mkdir(path.dirname(cachePath), { recursive: true });
    await writeFile(
      cachePath,
      serializePeekCache({
        refreshedAt: "2026-11-01T00:00:00.000Z",
        links: {
          "https://flaky.dev/": { status: "ok", httpStatus: 200, title: "Flaky" },
          "https://removed.dev/": { status: "ok", httpStatus: 200, title: "Removed" },
        },
      }),
    );

    const summary = await refreshPeekCache({
      postsDirectory,
      cachePath,
      imagesDirectory,
      fetch: fakeFetch({ "https://flaky.dev/": { errorCode: "ETIMEDOUT" } }),
      now: NOW,
      delayMs: 0,
    });

    expect(summary.keptLinks).toEqual([
      { url: "https://flaky.dev/", reason: "No response", posts: ["one.md"] },
    ]);

    expect(parsePeekCache(await readFile(cachePath, "utf8")).links).toEqual({
      "https://flaky.dev/": { status: "ok", httpStatus: 200, title: "Flaky" },
    });
  });

  it("checks only links without an entry when onlyNew is set", async () => {
    const { postsDirectory, cachePath, imagesDirectory } = await createWorkspace({
      "one.md": "[known](https://known.dev/) [new](https://new.dev/)",
    });

    await mkdir(path.dirname(cachePath), { recursive: true });
    await writeFile(
      cachePath,
      serializePeekCache({
        refreshedAt: "2026-11-01T00:00:00.000Z",
        links: { "https://known.dev/": { status: "ok", title: "Known" } },
      }),
    );

    const fetch = fakeFetch({ "https://new.dev/": { status: 200, html: titled("New") } });
    const summary = await refreshPeekCache({
      postsDirectory,
      cachePath,
      imagesDirectory,
      fetch,
      now: NOW,
      delayMs: 0,
      onlyNew: true,
    });

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(summary.checked).toBe(1);
    expect(summary.total).toBe(2);
    expect(Object.keys(parsePeekCache(await readFile(cachePath, "utf8")).links)).toEqual([
      "https://known.dev/",
      "https://new.dev/",
    ]);
  });

  it("checks at most the given number of links", async () => {
    const { postsDirectory, cachePath, imagesDirectory } = await createWorkspace({
      "one.md": "[a](https://a.dev/) [b](https://b.dev/) [c](https://c.dev/)",
    });
    const fetch = fakeFetch({
      "https://a.dev/": { status: 200, html: titled("A") },
      "https://b.dev/": { status: 200, html: titled("B") },
      "https://c.dev/": { status: 200, html: titled("C") },
    });

    const summary = await refreshPeekCache({
      postsDirectory,
      cachePath,
      imagesDirectory,
      fetch,
      now: NOW,
      delayMs: 0,
      limit: 2,
    });

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(summary.checked).toBe(2);
  });

  it("leaves the cache file alone when no entry changed", async () => {
    const workspace = await createWorkspace({ "one.md": "[a](https://a.dev/)" });
    const fetch = () => fakeFetch({ "https://a.dev/": { status: 200, html: titled("A") } });

    await refreshPeekCache({ ...workspace, fetch: fetch(), now: NOW, delayMs: 0 });
    await refreshPeekCache({
      ...workspace,
      fetch: fetch(),
      now: new Date("2027-01-01T00:00:00.000Z"),
      delayMs: 0,
    });

    expect(parsePeekCache(await readFile(workspace.cachePath, "utf8")).refreshedAt).toBe(
      NOW.toISOString(),
    );
  });

  it("does not write the cache in a dry run", async () => {
    const { postsDirectory, cachePath, imagesDirectory } = await createWorkspace({
      "one.md": "[a](https://a.dev/)",
    });

    const summary = await refreshPeekCache({
      postsDirectory,
      cachePath,
      imagesDirectory,
      fetch: fakeFetch({ "https://a.dev/": { status: 200, html: titled("A") } }),
      now: NOW,
      delayMs: 0,
      dryRun: true,
    });

    expect(summary.counts.ok).toBe(1);
    await expect(readFile(cachePath, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  });

  describe("preview images", () => {
    const POSTS = {
      "one.md": "[a](https://a.dev/) [b](https://b.dev/) [c](https://c.dev/)",
    };

    it("stores one resized file for links that share an image and records it on each entry", async () => {
      const workspace = await createWorkspace(POSTS);
      const shared = await png(1200, 630, "#014f86");
      const fetch = fakeFetch({
        "https://a.dev/": { status: 200, html: titled("A", "https://cdn.dev/shared.png") },
        "https://b.dev/": { status: 200, html: titled("B", "https://cdn.dev/shared.png") },
        "https://c.dev/": { status: 200, html: titled("C") },
        "https://cdn.dev/shared.png": { status: 200, bytes: shared, contentType: "image/png" },
      });

      const summary = await refreshPeekCache({ ...workspace, fetch, now: NOW, delayMs: 0 });
      const { links } = parsePeekCache(await readFile(workspace.cachePath, "utf8"));
      const image = { file: imageFileName(shared), width: 640, height: 336 };

      expect(summary.images).toEqual({ stored: 1, failed: 0, removed: 0 });
      expect(links["https://a.dev/"].image).toEqual(image);
      expect(links["https://b.dev/"].image).toEqual(image);
      expect(links["https://c.dev/"].image).toBeUndefined();
      expect(await readdir(workspace.imagesDirectory)).toEqual([image.file]);

      const stored = await sharp(path.join(workspace.imagesDirectory, image.file)).metadata();

      expect(stored).toMatchObject({ format: "heif", width: 640, height: 336 });
    });

    it("leaves the entry without an image when the download fails or is not an image", async () => {
      const workspace = await createWorkspace(POSTS);
      const fetch = fakeFetch({
        "https://a.dev/": { status: 200, html: titled("A", "https://cdn.dev/missing.png") },
        "https://b.dev/": { status: 200, html: titled("B", "https://cdn.dev/page.png") },
        "https://c.dev/": { status: 200, html: titled("C", "https://cdn.dev/broken.png") },
        "https://cdn.dev/missing.png": { status: 404 },
        "https://cdn.dev/page.png": { status: 200, html: "<html></html>" },
        "https://cdn.dev/broken.png": {
          status: 200,
          bytes: new TextEncoder().encode("not an image"),
          contentType: "image/png",
        },
      });

      const summary = await refreshPeekCache({ ...workspace, fetch, now: NOW, delayMs: 0 });
      const { links } = parsePeekCache(await readFile(workspace.cachePath, "utf8"));

      expect(summary.images).toEqual({ stored: 0, failed: 3, removed: 0 });
      expect(Object.values(links).every((entry) => entry.image === undefined)).toBe(true);
      expect(links["https://a.dev/"].title).toBe("A");
    });

    it("does not download an image again for a link that already has one", async () => {
      const workspace = await createWorkspace({ "one.md": "[a](https://a.dev/)" });
      const first = await png(800, 400, "#014f86");
      const pages = {
        "https://a.dev/": { status: 200, html: titled("A", "https://cdn.dev/first.png") },
        "https://cdn.dev/first.png": { status: 200, bytes: first, contentType: "image/png" },
      };

      await refreshPeekCache({ ...workspace, fetch: fakeFetch(pages), now: NOW, delayMs: 0 });

      // The page now names a different image address, as GitHub's pages do over time.
      const secondRun = fakeFetch({
        "https://a.dev/": { status: 200, html: titled("A", "https://cdn.dev/second.png") },
      });
      const summary = await refreshPeekCache({ ...workspace, fetch: secondRun, now: NOW, delayMs: 0 });
      const { links } = parsePeekCache(await readFile(workspace.cachePath, "utf8"));

      expect(secondRun).toHaveBeenCalledTimes(1);
      expect(summary.images).toEqual({ stored: 0, failed: 0, removed: 0 });
      expect(links["https://a.dev/"].image?.file).toBe(imageFileName(first));
    });

    it("downloads the image again when refreshImages is set and removes the file it replaces", async () => {
      const workspace = await createWorkspace({ "one.md": "[a](https://a.dev/)" });
      const first = await png(800, 400, "#014f86");
      const second = await png(800, 400, "#89c2d9");

      await refreshPeekCache({
        ...workspace,
        fetch: fakeFetch({
          "https://a.dev/": { status: 200, html: titled("A", "https://cdn.dev/card.png") },
          "https://cdn.dev/card.png": { status: 200, bytes: first, contentType: "image/png" },
        }),
        now: NOW,
        delayMs: 0,
      });
      await writeFile(path.join(workspace.imagesDirectory, "keep-me.txt"), "not one of ours");

      const summary = await refreshPeekCache({
        ...workspace,
        fetch: fakeFetch({
          "https://a.dev/": { status: 200, html: titled("A", "https://cdn.dev/card.png") },
          "https://cdn.dev/card.png": { status: 200, bytes: second, contentType: "image/png" },
        }),
        now: NOW,
        delayMs: 0,
        refreshImages: true,
      });

      expect(summary.images).toEqual({ stored: 1, failed: 0, removed: 1 });
      expect((await readdir(workspace.imagesDirectory)).sort()).toEqual(
        [imageFileName(second), "keep-me.txt"].sort(),
      );
    });

    it("writes no image in a dry run", async () => {
      const workspace = await createWorkspace({ "one.md": "[a](https://a.dev/)" });
      const fetch = fakeFetch({
        "https://a.dev/": { status: 200, html: titled("A", "https://cdn.dev/card.png") },
        "https://cdn.dev/card.png": {
          status: 200,
          bytes: await png(800, 400, "#014f86"),
          contentType: "image/png",
        },
      });

      const summary = await refreshPeekCache({ ...workspace, fetch, now: NOW, delayMs: 0, dryRun: true });

      expect(summary.images).toEqual({ stored: 1, failed: 0, removed: 0 });
      await expect(readdir(workspace.imagesDirectory)).rejects.toMatchObject({ code: "ENOENT" });
    });
  });
});
