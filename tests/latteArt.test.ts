import { describe, expect, it, vi } from "vitest";

import latteArt from "../scripts/latte-art/index.ts";
import {
  describeCard,
  describePostCard,
  getSymbolForTags,
  symbolNames,
  symbols,
} from "../scripts/latte-art/symbols.ts";
import { postSchema } from "../src/lib/postSchema.ts";

const size = { width: 1200, height: 630 };

function getContext(card: Record<string, unknown>, overrides = {}) {
  // These cards are refused before Chromium is needed, so the browser must stay closed.
  const browser = vi.fn(async () => {
    throw new Error("The browser should not open.");
  });

  return { card, size, deviceScaleFactor: 1, baseDir: ".", browser, ...overrides };
}

describe("getSymbolForTags", () => {
  it.each([
    [["css"], "css"],
    [["Accessibility", "css"], "accessibility"],
    [["zod"], "javascript"],
    [["playwright"], "testing"],
    [["mental-health"], "heart"],
  ])("draws the symbol of the first known tag in %j", (tags, symbol) => {
    expect(getSymbolForTags(tags)).toBe(symbol);
  });

  it("skips tags that have no symbol", () => {
    expect(getSymbolForTags(["announcements", "git"])).toBe("git");
  });

  it.each([[[]], [["announcements"]], [["constructor"]], [undefined], ["css"]])(
    "falls back to the fern for %j",
    (tags) => {
      expect(getSymbolForTags(tags)).toBe("fern");
    },
  );
});

describe("describeCard", () => {
  it("names the title and the picture, for og:image:alt", () => {
    expect(describeCard("What if...", "heart")).toBe(
      "“What if...” next to a cup of coffee with a heart drawn in the milk.",
    );
  });

  it.each(symbolNames)("has a description of %s", (name) => {
    expect(symbols[name].description).not.toBe("");
  });
});

describe("describePostCard", () => {
  const frontmatter = {
    title: "A Title That Is Too Long for Its Card",
    pubDate: new Date("2026-12-27"),
    description: "A post.",
    author: "Schalk Neethling",
    tags: ["css"],
  };

  it("names the shorter text when the post has one for its card", () => {
    const post = postSchema.parse({ ...frontmatter, ogCardText: " A Shorter Title " });

    expect(describePostCard(post)).toBe(describeCard("A Shorter Title", "css"));
  });

  it.each([undefined, "", " "])("names the title when ogCardText is %j", (ogCardText) => {
    const post = postSchema.parse({ ...frontmatter, ogCardText });

    expect(describePostCard(post)).toBe(describeCard(frontmatter.title, "css"));
  });
});

describe("latteArt", () => {
  it("refuses a card without a title", async () => {
    await expect(latteArt().render(getContext({ id: "empty", title: " " }))).rejects.toThrow(
      'Card "empty" needs a title.',
    );
  });

  it("refuses a symbol it cannot draw", async () => {
    const context = getContext({ id: "post", title: "Post", visual: { symbol: "teapot" } });

    await expect(latteArt().render(context)).rejects.toThrow(/Card "post" has an unknown symbol/);
  });

  it("refuses a card size it was not designed for", async () => {
    const context = getContext({ id: "post", title: "Post" }, { size: { width: 800, height: 800 } });

    await expect(latteArt().render(context)).rejects.toThrow("1200 by 630");
  });
});
