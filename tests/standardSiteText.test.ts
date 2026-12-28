import { describe, expect, it } from "vitest";

import { standardSite } from "../src/lib/standardSite";
import { createDocumentPayloads } from "../src/lib/standardSitePayloads";
import { extractStandardSiteText } from "../src/lib/standardSiteText";

describe("Standard.site plain-text extraction", () => {
  it("preserves meaningful Markdown prose without frontmatter or fenced code", () => {
    const markdown = `---
title: Hidden metadata
---
# A useful heading

A paragraph with [a useful link](https://example.com) and \`inline code\`.

- First item
- Second item

\`\`\`js
console.log("implementation noise");
\`\`\``;

    expect(extractStandardSiteText(markdown)).toBe(
      [
        "A useful heading",
        "A paragraph with a useful link and inline code.",
        "First item",
        "Second item",
      ].join("\n"),
    );
  });

  it("preserves prose inside MDX components without imports or JSX syntax", () => {
    const mdx = `import Aside from "../Aside.astro";

<Aside tone="note">
  Component-wrapped **prose** remains useful.
</Aside>

<Video src="demo.mp4" />

The final paragraph includes {dynamicValue} only as prose.`;

    expect(extractStandardSiteText(mdx)).toBe(
      [
        "Component-wrapped prose remains useful.",
        "The final paragraph includes only as prose.",
      ].join("\n"),
    );
  });

  it("reads a table as one line per row with separated cells", () => {
    const markdown = `Before the table.

|                  | AI works before the build                                      | AI works during the build                          |
| ---------------- | -------------------------------------------------------------- | -------------------------------------------------- |
| What happens     | A coding agent writes a scene or a template, and you commit it | The visualizer calls a model when it draws a card  |
| What CI needs    | No key                                                         | The key, unless the artwork is already saved       |

After the table.`;

    expect(extractStandardSiteText(markdown)).toBe(
      [
        "Before the table.",
        "AI works before the build · AI works during the build",
        "What happens · A coding agent writes a scene or a template, and you commit it · The visualizer calls a model when it draws a card",
        "What CI needs · No key · The key, unless the artwork is already saved",
        "After the table.",
      ].join("\n"),
    );
  });

  it("keeps the column position of an empty table cell", () => {
    const markdown = `| Feature | Chrome | Firefox |
| --- | --- | --- |
| Anchors |  | Yes |
|  | No | Yes |`;

    expect(extractStandardSiteText(markdown)).toBe(
      ["Feature · Chrome · Firefox", "Anchors · · Yes", "· No · Yes"].join(
        "\n",
      ),
    );
  });

  it("removes strikethrough, task list, and autolink syntax", () => {
    const markdown = `A ~~two~~ five part series, see www.example.com.

- [x] A finished task
- [ ] An open task`;

    expect(extractStandardSiteText(markdown)).toBe(
      [
        "A two five part series, see www.example.com.",
        "A finished task",
        "An open task",
      ].join("\n"),
    );
  });

  it("removes footnote markers and keeps the footnote text", () => {
    const markdown = `A claim.[^source]

[^source]: The first paragraph of the footnote.

    The second paragraph of the footnote.`;

    expect(extractStandardSiteText(markdown)).toBe(
      [
        "A claim.",
        "The first paragraph of the footnote.",
        "The second paragraph of the footnote.",
      ].join("\n"),
    );
  });

  it("names the post when a pipe inside braces splits a table cell", () => {
    const post = {
      id: "pipe-in-braces",
      body: "| a | b |\n| - | - |\n| x | {v | w} |",
      data: {
        title: "Example post",
        description: "An example.",
        pubDate: new Date("2026-07-01T00:00:00.000Z"),
        tags: ["atproto"],
        standardSite: { publish: true },
      },
    };

    expect(() => createDocumentPayloads([post], standardSite)).toThrow(
      /post "pipe-in-braces".*line 3, column 9.*`\{a \\\| b\}`/su,
    );
  });

  it.each(["`{v \\| w}`", "\\{v \\| w\\}"])(
    "reads the recommended table cell form %s",
    (cell) => {
      const markdown = `| a | b |\n| - | - |\n| x | ${cell} |`;

      expect(extractStandardSiteText(markdown)).toBe("a · b\nx · {v | w}");
    },
  );

  it("adds extracted text to a document payload", () => {
    const payload = createDocumentPayloads(
      [
        {
          id: "example-post",
          body: "## Example\n\nDiscoverable **post prose**.",
          data: {
            title: "Example post",
            description: "An example.",
            pubDate: new Date("2026-07-01T00:00:00.000Z"),
            tags: ["atproto"],
            standardSite: { publish: true },
          },
        },
      ],
      standardSite,
    )[0];

    expect(payload?.textContent).toBe("Example\nDiscoverable post prose.");
  });
});
