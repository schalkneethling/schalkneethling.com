import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { serializePeekCache, type PeekCache } from "../src/lib/peekCache";
import {
  createPeekPlugin,
  loadPeekCache,
  resolvePreview,
  type PeekSources,
} from "../src/lib/peekPlugin";

const SITE_URL = "https://schalkneethling.com/";
const NOW = new Date("2026-06-01T00:00:00.000Z");
const TARGET_PREVIEW = {
  title: "Target",
  description: "About Target",
  siteName: "Scripting on Caffeine",
};
const cache: PeekCache = {
  refreshedAt: "2026-05-01T00:00:00.000Z",
  links: {
    "https://developer.mozilla.org/docs/popover": {
      status: "ok",
      httpStatus: 200,
      title: "Popover API",
      description: "Show content on top of other content.",
      siteName: "MDN Web Docs",
      imageUrl: "https://developer.mozilla.org/card.png",
      image: { file: "0123456789abcdef.avif", width: 640, height: 336 },
    },
    "https://www.plain.dev/page": { status: "ok", httpStatus: 200, title: "Plain page" },
    "https://untitled.dev/file.pdf": { status: "ok", httpStatus: 200 },
    "https://gone.dev/": { status: "dead", httpStatus: 404 },
    "https://blocked.dev/": { status: "blocked", httpStatus: 403 },
  },
};
const sources: PeekSources = {
  siteUrl: SITE_URL,
  posts: new Map([["/posts/target", { title: "Target", description: "About Target" }]]),
  cache,
};
const tempDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("resolvePreview", () => {
  it.each([
    "/posts/target/",
    "/posts/target",
    "/posts/target/#section",
    "https://schalkneethling.com/posts/target/",
    "../target/",
  ])("finds the preview of the post that %j points at", (href) => {
    expect(resolvePreview(href, "/posts/current", sources)).toEqual({
      key: "/posts/target",
      preview: TARGET_PREVIEW,
    });
  });

  it.each([
    ["a link to a section of the same post", "#section"],
    ["a link to the post itself", "/posts/target/"],
  ])("returns undefined for %s", (_case, href) => {
    expect(resolvePreview(href, "/posts/target", sources)).toBeUndefined();
  });

  it.each([
    ["a post that does not exist", "/posts/missing/"],
    ["a page that is not a post", "/about/"],
    ["an external page that is not in the cache", "https://developer.mozilla.org/"],
    ["an external page that loaded without a title", "https://untitled.dev/file.pdf"],
    ["a dead external page", "https://gone.dev/"],
    ["a blocked external page", "https://blocked.dev/"],
    ["an address that is not a web page", "mailto:someone@a.dev"],
    ["a malformed address", "https://"],
  ])("returns undefined for %s", (_case, href) => {
    expect(resolvePreview(href, "/posts/current", sources)).toBeUndefined();
  });
});

describe("resolvePreview for an external page", () => {
  it("builds the preview from the cache entry, whatever section the link points at", () => {
    const expected = {
      key: "https://developer.mozilla.org/docs/popover",
      preview: {
        title: "Popover API",
        description: "Show content on top of other content.",
        siteName: "MDN Web Docs",
        image: { src: "/peek-images/0123456789abcdef.avif", width: 640, height: 336 },
      },
    };

    for (const fragment of ["", "#examples"]) {
      const href = `https://developer.mozilla.org/docs/popover${fragment}`;

      expect(resolvePreview(href, "/posts/current", sources)).toEqual(expected);
    }
  });

  it("labels a page that does not name its site with its host name", () => {
    expect(resolvePreview("https://www.plain.dev/page", "/posts/current", sources)).toEqual({
      key: "https://www.plain.dev/page",
      preview: { title: "Plain page", siteName: "plain.dev" },
    });
  });
});

describe("loadPeekCache", () => {
  it("treats a missing file as an empty cache", () => {
    expect(loadPeekCache(path.join(os.tmpdir(), "peek-no-such-cache.json")).links).toEqual({});
  });
});

describe("createPeekPlugin", () => {
  async function createPlugin() {
    const postsDirectory = await mkdtemp(path.join(os.tmpdir(), "peek-plugin-"));
    const frontmatter = `---\ntitle: Target\ndescription: About Target\npubDate: 2026-01-01\n---\n`;

    tempDirectories.push(postsDirectory);
    await writeFile(path.join(postsDirectory, "target.md"), frontmatter);
    await writeFile(path.join(postsDirectory, "current.mdx"), frontmatter);
    await writeFile(path.join(postsDirectory, "links.json"), serializePeekCache(cache));

    return {
      plugin: createPeekPlugin({
        siteUrl: SITE_URL,
        postsDirectory,
        cachePath: path.join(postsDirectory, "links.json"),
        now: NOW,
      }),
      postsDirectory,
    };
  }

  function createContext(filePath: string | undefined) {
    return {
      fileURL: filePath ? pathToFileURL(filePath) : undefined,
      data: { astro: { frontmatter: {} as Record<string, unknown> } },
      setProperty: vi.fn(),
      setAttribute: vi.fn(),
    };
  }

  it("marks each HTML link that has a preview and records the previews in the frontmatter", async () => {
    const { plugin, postsDirectory } = await createPlugin();
    const ctx = createContext(path.join(postsDirectory, "current.mdx"));
    const toPost = { properties: { href: "/posts/target/" } };
    const toExternalPage = { properties: { href: "https://www.plain.dev/page#intro" } };
    const withoutPreview = { properties: { href: "https://gone.dev/" } };

    plugin.element.visit(toPost, ctx);
    plugin.element.visit(toExternalPage, ctx);
    plugin.element.visit(withoutPreview, ctx);
    plugin.element.visit({ properties: {} }, ctx);

    expect(ctx.setProperty.mock.calls).toEqual([
      [toPost, "interestfor", "peek-card"],
      [toExternalPage, "interestfor", "peek-card"],
    ]);
    expect(ctx.data.astro.frontmatter).toEqual({
      peek: {
        "/posts/target": TARGET_PREVIEW,
        "https://www.plain.dev/page": { title: "Plain page", siteName: "plain.dev" },
      },
    });
  });

  it("marks a JSX link in an MDX file and skips an href written as an expression", async () => {
    const { plugin, postsDirectory } = await createPlugin();
    const ctx = createContext(path.join(postsDirectory, "current.mdx"));
    const literal = {
      attributes: [{ type: "mdxJsxAttribute", name: "href", value: "/posts/target/" }],
    };
    const expression = {
      attributes: [
        { type: "mdxJsxAttribute", name: "href", value: { type: "mdxJsxAttributeValueExpression" } },
      ],
    };

    plugin.mdxJsxTextElement.visit(literal, ctx);
    plugin.mdxJsxFlowElement.visit(expression, ctx);

    expect(ctx.setAttribute).toHaveBeenCalledExactlyOnceWith(literal, "interestfor", "peek-card");
  });

  it("leaves a document outside the posts directory untouched", async () => {
    const { plugin, postsDirectory } = await createPlugin();
    const link = { properties: { href: "/posts/target/" } };

    for (const filePath of [path.join(postsDirectory, "..", "project.md"), undefined]) {
      const ctx = createContext(filePath);

      plugin.element.visit(link, ctx);

      expect(ctx.setProperty).not.toHaveBeenCalled();
      expect(ctx.data.astro.frontmatter).toEqual({});
    }
  });

  it("names itself with a fingerprint of its sources and only visits anchors", async () => {
    const { plugin } = await createPlugin();

    expect(plugin.name).toMatch(/^peek:[0-9a-f]{12}$/u);
    expect(plugin.element.filter).toEqual(["a"]);
  });
});
