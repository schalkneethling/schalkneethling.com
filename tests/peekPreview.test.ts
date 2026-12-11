import { describe, expect, it } from "vitest";
import { peekLinkKey } from "../src/lib/peekLinks";
import { peekDataKey } from "../src/lib/peekPreview";

const SITE_ORIGIN = "https://schalkneethling.com";

describe("peekDataKey", () => {
  it.each([
    ["https://schalkneethling.com/posts/a/", "/posts/a"],
    ["https://schalkneethling.com/posts/a", "/posts/a"],
    ["https://schalkneethling.com/posts/a/#heading", "/posts/a"],
    ["https://schalkneethling.com/blog/?page=2#top", "/blog?page=2"],
    ["https://schalkneethling.com/", "/"],
  ])("keys the site link %j by its path, %j", (href, expected) => {
    expect(peekDataKey(new URL(href), [SITE_ORIGIN])).toBe(expected);
  });

  it("gives a site link the same key on every origin that counts as the site", () => {
    const origins = ["http://localhost:4321", SITE_ORIGIN];

    expect(peekDataKey(new URL("http://localhost:4321/posts/a/"), origins)).toBe("/posts/a");
    expect(peekDataKey(new URL("https://schalkneethling.com/posts/a/"), origins)).toBe("/posts/a");
  });

  it.each([
    "https://a.dev/page#section",
    "https://a.dev/page/?tab=one",
    "https://github.com/schalkneethling",
  ])("keys the external link %j the way the cache does", (href) => {
    expect(peekDataKey(new URL(href), [SITE_ORIGIN])).toBe(peekLinkKey(href, SITE_ORIGIN));
  });

  it("does not change the address it was given", () => {
    const url = new URL("https://a.dev/page#section");

    peekDataKey(url, [SITE_ORIGIN]);
    expect(url.hash).toBe("#section");
  });
});
