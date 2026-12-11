import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createPeekPlugin, resolvePreview, type PeekSources } from "../src/lib/peekPlugin";

const SITE_URL = "https://schalkneethling.com/";
const NOW = new Date("2026-06-01T00:00:00.000Z");
const TARGET_PREVIEW = {
  title: "Target",
  description: "About Target",
  siteName: "Scripting on Caffeine",
};
const sources: PeekSources = {
  siteUrl: SITE_URL,
  posts: new Map([["/posts/target", { title: "Target", description: "About Target" }]]),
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
    ["an external page", "https://developer.mozilla.org/"],
    ["an address that is not a web page", "mailto:someone@a.dev"],
    ["a malformed address", "https://"],
  ])("returns undefined for %s", (_case, href) => {
    expect(resolvePreview(href, "/posts/current", sources)).toBeUndefined();
  });
});

describe("createPeekPlugin", () => {
  async function createPlugin() {
    const postsDirectory = await mkdtemp(path.join(os.tmpdir(), "peek-plugin-"));
    const frontmatter = `---\ntitle: Target\ndescription: About Target\npubDate: 2026-01-01\n---\n`;

    tempDirectories.push(postsDirectory);
    await writeFile(path.join(postsDirectory, "target.md"), frontmatter);
    await writeFile(path.join(postsDirectory, "current.mdx"), frontmatter);

    return {
      plugin: createPeekPlugin({ siteUrl: SITE_URL, postsDirectory, now: NOW }),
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

  it("marks an HTML link that has a preview and records the preview in the frontmatter", async () => {
    const { plugin, postsDirectory } = await createPlugin();
    const ctx = createContext(path.join(postsDirectory, "current.mdx"));
    const withPreview = { properties: { href: "/posts/target/" } };
    const withoutPreview = { properties: { href: "https://developer.mozilla.org/" } };

    plugin.element.visit(withPreview, ctx);
    plugin.element.visit(withoutPreview, ctx);
    plugin.element.visit({ properties: {} }, ctx);

    expect(ctx.setProperty).toHaveBeenCalledExactlyOnceWith(withPreview, "interestfor", "peek-card");
    expect(ctx.data.astro.frontmatter).toEqual({ peek: { "/posts/target": TARGET_PREVIEW } });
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
