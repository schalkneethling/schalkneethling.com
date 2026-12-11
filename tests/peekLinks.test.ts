import { describe, expect, it } from "vitest";
import {
  extractLinkHrefs,
  isFetchableExternalLink,
  isSiteLink,
  peekLinkKey,
} from "../src/lib/peekLinks";

const SITE_URL = "https://schalkneethling.com/";

describe("extractLinkHrefs", () => {
  it("finds inline links, reference definitions, and autolinks in Markdown", () => {
    const source = [
      "---",
      "title: https://frontmatter.example/not-a-link",
      "---",
      "Read [the guide](https://a.dev/guide) and [the spec][spec].",
      "",
      "See <https://auto.dev/page> too.",
      "",
      '[spec]: https://spec.dev/ "The spec"',
    ].join("\n");

    expect(extractLinkHrefs(source, "md")).toEqual([
      "https://a.dev/guide",
      "https://auto.dev/page",
      "https://spec.dev/",
    ]);
  });

  it("finds anchor tags written as HTML in Markdown", () => {
    const source = [
      `Inline <a href="https://inline.dev/" target="_blank">one</a>.`,
      "",
      "<p>",
      `  <a class="button" href='https://block.dev/'>two</a>`,
      "</p>",
    ].join("\n");

    expect(extractLinkHrefs(source, "md")).toEqual(["https://inline.dev/", "https://block.dev/"]);
  });

  it("finds anchor elements in MDX and skips an href written as an expression", () => {
    const source = [
      `import Thing from "../components/Thing.astro";`,
      "",
      `A [Markdown link](https://md.dev/) and <a href="https://jsx.dev/">a JSX link</a>.`,
      "",
      `<a href={"https://expression.dev/"}>skipped</a>`,
      "",
      `<Thing href="https://component.dev/" />`,
    ].join("\n");

    expect(extractLinkHrefs(source, "mdx")).toEqual(["https://md.dev/", "https://jsx.dev/"]);
  });

  it("ignores addresses inside code", () => {
    const source = [
      "Use `[text](https://inline-code.dev/)` for a link.",
      "",
      "```html",
      '<a href="https://fenced.dev/">link</a>',
      "```",
    ].join("\n");

    expect(extractLinkHrefs(source, "md")).toEqual([]);
  });

  it("keeps duplicates and relative addresses for the caller to handle", () => {
    const source = "[one](/posts/a/) [two](/posts/a/) [three](#section)";

    expect(extractLinkHrefs(source, "md")).toEqual(["/posts/a/", "/posts/a/", "#section"]);
  });
});

describe("peekLinkKey", () => {
  it.each([
    ["https://a.dev/page#section", "https://a.dev/page"],
    ["https://a.dev/page?tab=one#section", "https://a.dev/page?tab=one"],
    ["https://A.dev", "https://a.dev/"],
    ["/posts/a/#heading", "https://schalkneethling.com/posts/a/"],
    ["#heading", "https://schalkneethling.com/"],
  ])("turns %j into %j", (href, expected) => {
    expect(peekLinkKey(href, SITE_URL)).toBe(expected);
  });

  it.each(["mailto:someone@a.dev", "tel:+123", "javascript:void(0)", "https://"])(
    "returns undefined for %j",
    (href) => {
      expect(peekLinkKey(href, SITE_URL)).toBeUndefined();
    },
  );
});

describe("isSiteLink", () => {
  it.each([
    ["https://schalkneethling.com/posts/a/", true],
    ["https://www.schalkneethling.com/posts/a/", true],
    ["https://notschalkneethling.com/", false],
    ["https://github.com/schalkneethling", false],
  ])("%j is a site link: %j", (linkKey, expected) => {
    expect(isSiteLink(linkKey, SITE_URL)).toBe(expected);
  });
});

describe("isFetchableExternalLink", () => {
  it.each(["https://github.com/a/b", "https://developer.mozilla.org/en-US/"])(
    "accepts %j",
    (linkKey) => {
      expect(isFetchableExternalLink(linkKey, SITE_URL)).toBe(true);
    },
  );

  it.each([
    "https://schalkneethling.com/posts/a/",
    "http://localhost:4321/",
    "http://127.0.0.1:8080/",
    "https://example.com/",
    "https://www.example.org/page",
    "https://myapp.test/",
    "https://api.localhost/",
  ])("rejects %j", (linkKey) => {
    expect(isFetchableExternalLink(linkKey, SITE_URL)).toBe(false);
  });
});
