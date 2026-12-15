import { describe, expect, it } from "vitest";
import {
  classifyLinkCheck,
  formatRefreshReport,
  parsePeekCache,
  resolveCacheEntry,
  serializePeekCache,
  type PeekCacheEntry,
} from "../src/lib/peekCache";

const URL = "https://a.dev/page";
const PREVIOUS_OK: PeekCacheEntry = { status: "ok", httpStatus: 200, title: "Old title" };

describe("classifyLinkCheck", () => {
  it.each([
    [200, "ok"],
    [204, "ok"],
    [404, "dead"],
    [410, "dead"],
    [403, "blocked"],
    [429, "blocked"],
    [500, "blocked"],
    [999, "blocked"],
  ] as const)("classifies HTTP %i as %s", (httpStatus, expected) => {
    expect(classifyLinkCheck({ url: URL, httpStatus })).toBe(expected);
  });

  it("classifies a host name that does not resolve as dead", () => {
    expect(classifyLinkCheck({ url: URL, errorCode: "ENOTFOUND" })).toBe("dead");
  });

  it("classifies any other failed request as unreachable", () => {
    expect(classifyLinkCheck({ url: URL, errorCode: "ECONNRESET" })).toBe("unreachable");
    expect(classifyLinkCheck({ url: URL, error: "The operation timed out" })).toBe("unreachable");
  });
});

describe("resolveCacheEntry", () => {
  it("stores the metadata of a page that loaded", () => {
    const html = `<title>New title</title><meta property="og:image" content="/card.png">`;

    expect(
      resolveCacheEntry(PREVIOUS_OK, {
        url: URL,
        httpStatus: 200,
        finalUrl: "https://b.dev/moved/page",
        html,
      }),
    ).toEqual({
      status: "ok",
      httpStatus: 200,
      title: "New title",
      imageUrl: "https://b.dev/card.png",
    });
  });

  it("keeps the stored image while the page still names a preview image", () => {
    const image = { file: "0123456789abcdef.avif", width: 640, height: 336 };
    const previous: PeekCacheEntry = { ...PREVIOUS_OK, imageUrl: "https://a.dev/old.png", image };
    const withImage = `<title>T</title><meta property="og:image" content="https://a.dev/new.png">`;

    expect(resolveCacheEntry(previous, { url: URL, httpStatus: 200, html: withImage })).toEqual({
      status: "ok",
      httpStatus: 200,
      title: "T",
      imageUrl: "https://a.dev/new.png",
      image,
    });
    expect(
      resolveCacheEntry(previous, { url: URL, httpStatus: 200, html: "<title>T</title>" }),
    ).toEqual({ status: "ok", httpStatus: 200, title: "T" });
  });

  it("stores an entry without metadata for a page that loaded but is not HTML", () => {
    expect(resolveCacheEntry(undefined, { url: URL, httpStatus: 200 })).toEqual({
      status: "ok",
      httpStatus: 200,
    });
  });

  it.each([
    ["blocked", { url: URL, httpStatus: 403 }],
    ["unreachable", { url: URL, error: "timeout" }],
  ] as const)("keeps a previous ok entry when the check is %s", (_status, check) => {
    expect(resolveCacheEntry(PREVIOUS_OK, check)).toBe(PREVIOUS_OK);
  });

  it("records a blocked check when there is no previous ok entry", () => {
    expect(resolveCacheEntry(undefined, { url: URL, httpStatus: 403 })).toEqual({
      status: "blocked",
      httpStatus: 403,
    });
    expect(
      resolveCacheEntry({ status: "dead", httpStatus: 404 }, { url: URL, error: "timeout" }),
    ).toEqual({ status: "unreachable" });
  });

  it("replaces a previous ok entry when the page is dead", () => {
    expect(resolveCacheEntry(PREVIOUS_OK, { url: URL, httpStatus: 404 })).toEqual({
      status: "dead",
      httpStatus: 404,
    });
  });
});

describe("serializePeekCache", () => {
  it("sorts the links by address and round-trips through parsePeekCache", () => {
    const cache = {
      refreshedAt: "2026-12-01T00:00:00.000Z",
      links: {
        "https://b.dev/": { status: "ok", title: "B" },
        "https://a.dev/": { status: "dead", httpStatus: 404 },
      },
    } as const;
    const serialized = serializePeekCache(cache);

    expect(serialized.indexOf("https://a.dev/")).toBeLessThan(serialized.indexOf("https://b.dev/"));
    expect(serialized.endsWith("}\n")).toBe(true);
    expect(parsePeekCache(serialized)).toEqual(cache);
  });
});

describe("formatRefreshReport", () => {
  const counts = { ok: 3, dead: 1, blocked: 2, unreachable: 0 };
  const images = { stored: 4, failed: 1, removed: 2 };

  it("lists each dead link with the posts that contain it", () => {
    const report = formatRefreshReport({
      total: 10,
      checked: 6,
      counts,
      deadLinks: [{ url: "https://gone.dev/", reason: "HTTP 404", posts: ["one.md", "two.mdx"] }],
      keptLinks: [],
      images,
    });

    expect(report).toContain("Checked 6 of 10 links in posts.");
    expect(report).toContain("| Blocked by the server | 2 |");
    expect(report).toContain("Stored 4, failed 1, removed 2 that no link uses any more.");
    expect(report).toContain("- <https://gone.dev/> (HTTP 404)\n  - `one.md`\n  - `two.mdx`");
  });

  it("says so when there are no dead links", () => {
    const report = formatRefreshReport({
      total: 5,
      checked: 5,
      counts: { ...counts, dead: 0 },
      deadLinks: [],
      keptLinks: [],
      images,
    });

    expect(report).toContain("## Dead links\n\nNone found.");
    expect(report).not.toContain("Previews kept");
  });

  it("lists each link that kept its preview without loading", () => {
    const report = formatRefreshReport({
      total: 5,
      checked: 5,
      counts,
      deadLinks: [],
      keptLinks: [{ url: "https://down.dev/", reason: "HTTP 500", posts: ["one.md"] }],
      images,
    });

    expect(report).toContain("## Previews kept without a fresh check");
    expect(report).toContain("- <https://down.dev/> (HTTP 500)\n  - `one.md`");
  });
});
