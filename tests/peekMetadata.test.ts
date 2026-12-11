import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  PEEK_DESCRIPTION_MAX_LENGTH,
  PEEK_TITLE_MAX_LENGTH,
  capLength,
  extractPeekMetadata,
} from "../src/lib/peekMetadata";

const PAGE_URL = "https://example.com/articles/one";

function page(head: string) {
  return `<!doctype html><html><head>${head}</head><body><p>Body</p></body></html>`;
}

describe("extractPeekMetadata", () => {
  it("reads the Open Graph tags", () => {
    const html = page(`
      <title>Fallback title</title>
      <meta property="og:title" content="Anchor positioning">
      <meta property="og:description" content="Tether one element to another.">
      <meta property="og:site_name" content="Example Docs">
      <meta property="og:image" content="https://cdn.example.com/card.png">
    `);

    expect(extractPeekMetadata(html, PAGE_URL)).toEqual({
      title: "Anchor positioning",
      description: "Tether one element to another.",
      siteName: "Example Docs",
      imageUrl: "https://cdn.example.com/card.png",
    });
  });

  it("accepts Open Graph tags written with the name attribute, as MDN does", () => {
    const html = page(`
      <meta name="og:title" content="Popover API">
      <meta name="og:image" content="https://developer.mozilla.org/mdn-social-share.png">
    `);

    expect(extractPeekMetadata(html, PAGE_URL)).toEqual({
      title: "Popover API",
      imageUrl: "https://developer.mozilla.org/mdn-social-share.png",
    });
  });

  it("falls back to the title element and the description meta tag", () => {
    const html = page(`
      <title>Plain page</title>
      <meta name="description" content="A page without Open Graph tags.">
    `);

    expect(extractPeekMetadata(html, PAGE_URL)).toEqual({
      title: "Plain page",
      description: "A page without Open Graph tags.",
    });
  });

  it("falls back when an Open Graph tag is present but empty", () => {
    const html = page(`
      <title>Real title</title>
      <meta property="og:title" content="   ">
      <meta property="og:description" content="">
      <meta name="description" content="Real description.">
    `);

    expect(extractPeekMetadata(html, PAGE_URL)).toEqual({
      title: "Real title",
      description: "Real description.",
    });
  });

  it("uses the first tag that has content when a key is repeated", () => {
    const html = page(`
      <meta property="og:title" content="">
      <meta property="og:title" content="First real title">
      <meta property="og:title" content="Second title">
    `);

    expect(extractPeekMetadata(html, PAGE_URL).title).toBe("First real title");
  });

  it("matches meta keys without regard to letter case", () => {
    const html = page(`<meta property="OG:Title" content="Shouted">`);

    expect(extractPeekMetadata(html, PAGE_URL).title).toBe("Shouted");
  });

  it("returns an empty object when the page has no usable metadata", () => {
    expect(extractPeekMetadata(page(""), PAGE_URL)).toEqual({});
    expect(extractPeekMetadata("", PAGE_URL)).toEqual({});
  });

  it("collapses whitespace and line breaks", () => {
    const html = page(`<title>
      Spread   over
      lines
    </title>`);

    expect(extractPeekMetadata(html, PAGE_URL).title).toBe("Spread over lines");
  });

  it("decodes character references and keeps markup as plain text", () => {
    const html = page(`
      <meta property="og:title" content="Tom &amp; Jerry &lt;script&gt;alert(1)&lt;/script&gt;">
    `);

    expect(extractPeekMetadata(html, PAGE_URL).title).toBe(
      "Tom & Jerry <script>alert(1)</script>",
    );
  });

  it("caps the title and the description", () => {
    const html = page(`
      <meta property="og:title" content="${"t".repeat(500)}">
      <meta property="og:description" content="${"d".repeat(500)}">
    `);
    const metadata = extractPeekMetadata(html, PAGE_URL);

    expect(Array.from(metadata.title ?? "")).toHaveLength(PEEK_TITLE_MAX_LENGTH);
    expect(Array.from(metadata.description ?? "")).toHaveLength(PEEK_DESCRIPTION_MAX_LENGTH);
    expect(metadata.title?.endsWith("…")).toBe(true);
  });

  describe("the image address", () => {
    it.each([
      ["/images/card.png", "https://example.com/images/card.png"],
      ["card.png", "https://example.com/articles/card.png"],
      ["//cdn.example.com/card.png", "https://cdn.example.com/card.png"],
      ["/images/my  card.png", "https://example.com/images/my%20%20card.png"],
      ["  /images/card.png  ", "https://example.com/images/card.png"],
    ])("resolves %j against the page address", (content, expected) => {
      const html = page(`<meta property="og:image" content="${content}">`);

      expect(extractPeekMetadata(html, PAGE_URL).imageUrl).toBe(expected);
    });

    it.each([
      "javascript:alert(1)",
      "data:image/png;base64,AAAA",
      "file:///etc/passwd",
      "https://",
    ])("rejects %j", (content) => {
      const html = page(`<meta property="og:image" content="${content}">`);

      expect(extractPeekMetadata(html, PAGE_URL).imageUrl).toBeUndefined();
    });
  });
});

describe("capLength", () => {
  it("returns a short value unchanged", () => {
    expect(capLength("short", 10)).toBe("short");
    expect(capLength("exactly ten", 11)).toBe("exactly ten");
  });

  it("does not leave a space before the ellipsis", () => {
    expect(capLength("one two three", 5)).toBe("one…");
  });

  it("does not cut an emoji in half", () => {
    expect(capLength("😀😀😀😀", 3)).toBe("😀😀…");
  });

  it("returns nothing when the maximum leaves no room for a character", () => {
    expect(capLength("abc", 0)).toBe("");
    expect(capLength("abc", -1)).toBe("");
  });

  it("never returns more characters than the maximum", () => {
    fc.assert(
      fc.property(
        fc.string({ unit: "grapheme" }),
        fc.integer({ min: 0, max: 50 }),
        (value, maxLength) => {
          expect(Array.from(capLength(value, maxLength)).length).toBeLessThanOrEqual(maxLength);
        },
      ),
    );
  });
});
