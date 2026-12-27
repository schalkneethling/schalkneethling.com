import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkMdx from "remark-mdx";
import remarkParse from "remark-parse";
import { unified } from "unified";

interface MarkdownNode {
  readonly type: string;
  readonly value?: string;
  readonly alt?: string;
  readonly children?: readonly MarkdownNode[];
}

const parser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkMdx)
  .use(remarkFrontmatter, ["yaml"]);

const ignoredNodeTypes = new Set([
  "code",
  "html",
  "yaml",
  "mdxjsEsm",
  "mdxFlowExpression",
  "mdxTextExpression",
]);

const blockNodeTypes = new Set([
  "root",
  "blockquote",
  "list",
  "listItem",
  "mdxJsxFlowElement",
  "footnoteDefinition",
]);

const tableCellSeparator = " · ";

function tableText(table: MarkdownNode) {
  const rows =
    table.children?.map((row) => row.children?.map(nodeText) ?? []) ?? [];
  const [header = [], ...bodyRows] = rows;
  // A comparison table often leaves its top-left header cell empty.
  const startsWithEmptyCell = header[0] === "";
  const headerCells = startsWithEmptyCell ? header.slice(1) : header;
  return [headerCells, ...bodyRows]
    .map((cells) => cells.join(tableCellSeparator))
    .join("\n");
}

function nodeText(node: MarkdownNode): string {
  if (ignoredNodeTypes.has(node.type)) {
    return "";
  }

  if (node.type === "text" || node.type === "inlineCode") {
    return node.value ?? "";
  }

  if (node.type === "image") {
    return node.alt ?? "";
  }

  if (node.type === "table") {
    return tableText(node);
  }

  const separator = blockNodeTypes.has(node.type) ? "\n" : "";
  return node.children?.map(nodeText).join(separator) ?? "";
}

export function extractStandardSiteText(source: string) {
  return nodeText(parser.parse(source) as MarkdownNode)
    .split(/\n+/u)
    .map((line) => line.replace(/\s+/gu, " ").trim())
    .filter(Boolean)
    .join("\n");
}
