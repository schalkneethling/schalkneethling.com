import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { fingerprint, loadPostSummaries } from "../src/lib/peekPostSummaries";

const NOW = new Date("2026-06-01T00:00:00.000Z");
const tempDirectories: string[] = [];

function post(title: string, pubDate: string) {
  return `---\ntitle: "${title}"\ndescription: "About ${title}"\npubDate: ${pubDate}\n---\nBody`;
}

async function createPosts(posts: Record<string, string>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "peek-posts-"));

  tempDirectories.push(directory);

  for (const [filename, source] of Object.entries(posts)) {
    await writeFile(path.join(directory, filename), source);
  }

  return directory;
}

afterEach(async () => {
  await Promise.all(
    tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("loadPostSummaries", () => {
  it("keys each published post by its path on the site", async () => {
    const directory = await createPosts({
      "first-post.md": post("First", "2026-01-01"),
      "Second-Post.mdx": post("Second", "2026-02-01T10:00:00Z"),
    });

    expect(loadPostSummaries(directory, NOW)).toEqual(
      new Map([
        ["/posts/first-post", { title: "First", description: "About First" }],
        ["/posts/second-post", { title: "Second", description: "About Second" }],
      ]),
    );
  });

  it("leaves out a post that is not published yet, has no usable frontmatter, or is not a post file", async () => {
    const directory = await createPosts({
      "future.md": post("Future", "2026-12-31"),
      "no-frontmatter.md": "Just a body",
      "no-description.md": "---\ntitle: Only a title\npubDate: 2026-01-01\n---\n",
      "bad-date.md": post("Bad date", "someday"),
      "notes.txt": post("Notes", "2026-01-01"),
    });

    expect(loadPostSummaries(directory, NOW).size).toBe(0);
  });
});

describe("fingerprint", () => {
  it("is stable for equal values and changes when a value changes", () => {
    const posts = new Map([["/posts/a", { title: "A", description: "About A" }]]);
    const edited = new Map([["/posts/a", { title: "A, edited", description: "About A" }]]);

    expect(fingerprint("https://a.dev/", posts)).toBe(fingerprint("https://a.dev/", new Map(posts)));
    expect(fingerprint("https://a.dev/", posts)).not.toBe(fingerprint("https://a.dev/", edited));
    expect(fingerprint("https://a.dev/", posts)).not.toBe(fingerprint("https://b.dev/", posts));
  });
});
