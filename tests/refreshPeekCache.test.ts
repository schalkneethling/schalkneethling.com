import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { collectPostLinks, refreshPeekCache } from "../scripts/refresh-peek-cache.ts";
import { parsePeekCache, serializePeekCache } from "../src/lib/peekCache";

const NOW = new Date("2026-12-01T00:00:00.000Z");
const tempWorkspaceRoots: string[] = [];

type FakeResponse =
  | { readonly status: number; readonly html?: string; readonly contentType?: string }
  | { readonly errorCode: string };

async function createWorkspace(posts: Record<string, string>) {
  const root = await mkdtemp(path.join(os.tmpdir(), "peek-cache-"));
  const postsDirectory = path.join(root, "posts");
  const cachePath = path.join(root, "cache", "links.json");

  tempWorkspaceRoots.push(root);
  await mkdir(postsDirectory, { recursive: true });

  for (const [filename, source] of Object.entries(posts)) {
    await writeFile(path.join(postsDirectory, filename), source);
  }

  return { postsDirectory, cachePath };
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

    return new Response(response.html ?? "", {
      status: response.status,
      headers: { "content-type": response.contentType ?? "text/html; charset=utf-8" },
    });
  });
}

function titled(title: string) {
  return `<html><head><title>${title}</title></head></html>`;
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
    const { postsDirectory, cachePath } = await createWorkspace({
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

    const summary = await refreshPeekCache({ postsDirectory, cachePath, fetch, now: NOW, delayMs: 0 });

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
    const { postsDirectory, cachePath } = await createWorkspace({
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
    const { postsDirectory, cachePath } = await createWorkspace({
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
    const { postsDirectory, cachePath } = await createWorkspace({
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
      fetch,
      now: NOW,
      delayMs: 0,
      limit: 2,
    });

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(summary.checked).toBe(2);
  });

  it("does not write the cache in a dry run", async () => {
    const { postsDirectory, cachePath } = await createWorkspace({
      "one.md": "[a](https://a.dev/)",
    });

    const summary = await refreshPeekCache({
      postsDirectory,
      cachePath,
      fetch: fakeFetch({ "https://a.dev/": { status: 200, html: titled("A") } }),
      now: NOW,
      delayMs: 0,
      dryRun: true,
    });

    expect(summary.counts.ok).toBe(1);
    await expect(readFile(cachePath, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  });
});
