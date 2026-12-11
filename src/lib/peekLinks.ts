import remarkFrontmatter from "remark-frontmatter";
import remarkMdx from "remark-mdx";
import remarkParse from "remark-parse";
import { unified } from "unified";

export type PostFormat = "md" | "mdx";

interface JsxAttribute {
  readonly type: string;
  readonly name?: string;
  readonly value?: unknown;
}

interface MarkdownNode {
  readonly type: string;
  readonly url?: string;
  readonly value?: string;
  readonly name?: string | null;
  readonly attributes?: readonly JsxAttribute[];
  readonly children?: readonly MarkdownNode[];
}

const markdownParser = unified().use(remarkParse).use(remarkFrontmatter, ["yaml"]);
const mdxParser = unified()
  .use(remarkParse)
  .use(remarkMdx)
  .use(remarkFrontmatter, ["yaml"]);

/** Node types whose text is shown to the reader as code, never as a link. */
const codeNodeTypes = new Set(["code", "inlineCode", "yaml"]);
const jsxElementTypes = new Set(["mdxJsxTextElement", "mdxJsxFlowElement"]);

const HTML_ANCHOR_HREF_PATTERN = /<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/giu;

/**
 * Hosts that never have a page worth previewing: the reader's own machine and
 * the domains reserved for documentation examples (RFC 2606 and RFC 6761).
 */
const UNFETCHABLE_HOST_PATTERN =
  /^(?:localhost|127\.0\.0\.1|\[::1\]|(?:.+\.)?example\.(?:com|org|net)|.+\.(?:test|localhost|example|invalid))$/u;

function jsxAnchorHref(node: MarkdownNode) {
  const isAnchor = jsxElementTypes.has(node.type) && node.name === "a";

  if (!isAnchor) {
    return undefined;
  }

  const href = node.attributes?.find(
    (attribute) => attribute.type === "mdxJsxAttribute" && attribute.name === "href",
  );

  // An href written as an expression, such as href={url}, has an object value.
  // Its address is only known when the page renders, so it is skipped here.
  return typeof href?.value === "string" ? href.value : undefined;
}

function htmlAnchorHrefs(html: string) {
  return Array.from(html.matchAll(HTML_ANCHOR_HREF_PATTERN), (match) => match[1] ?? match[2]);
}

function collectHrefs(node: MarkdownNode, hrefs: string[]) {
  if (codeNodeTypes.has(node.type)) {
    return;
  }

  if ((node.type === "link" || node.type === "definition") && node.url) {
    hrefs.push(node.url);
  }

  if (node.type === "html" && node.value) {
    hrefs.push(...htmlAnchorHrefs(node.value));
  }

  const jsxHref = jsxAnchorHref(node);

  if (jsxHref) {
    hrefs.push(jsxHref);
  }

  node.children?.forEach((child) => collectHrefs(child, hrefs));
}

/**
 * Lists the address of every link in a post's source, in document order and
 * with duplicates kept. It finds Markdown links, link reference definitions,
 * and `<a href="...">` tags. It does not find a bare address that Markdown
 * turns into a link while rendering, or an `href` written as an expression.
 */
export function extractLinkHrefs(source: string, format: PostFormat) {
  const parser = format === "mdx" ? mdxParser : markdownParser;
  const hrefs: string[] = [];

  collectHrefs(parser.parse(source) as MarkdownNode, hrefs);
  return hrefs;
}

/**
 * Turns a link address into the key Peek stores it under: the absolute http
 * or https address without its fragment. Two links to different sections of
 * one page share a key, because they share that page's preview.
 *
 * @param href The address as written in the post.
 * @param baseUrl The address a relative `href` is resolved against.
 * @returns The key, or `undefined` for an address that is not a web page,
 * such as `mailto:` or a malformed value.
 */
export function peekLinkKey(href: string, baseUrl: string) {
  let url: URL;

  try {
    url = new URL(href, baseUrl);
  } catch {
    return undefined;
  }

  const isWebUrl = url.protocol === "https:" || url.protocol === "http:";

  if (!isWebUrl) {
    return undefined;
  }

  url.hash = "";
  return url.href;
}

function withoutWww(hostname: string) {
  return hostname.replace(/^www\./u, "");
}

/** Whether `linkKey` points at a page on the site itself. */
export function isSiteLink(linkKey: string, siteUrl: string) {
  return withoutWww(new URL(linkKey).hostname) === withoutWww(new URL(siteUrl).hostname);
}

/**
 * Whether the refresh script should fetch `linkKey`: it is on another site,
 * and its host is not a local or reserved example host.
 */
export function isFetchableExternalLink(linkKey: string, siteUrl: string) {
  const { hostname } = new URL(linkKey);

  return !isSiteLink(linkKey, siteUrl) && !UNFETCHABLE_HOST_PATTERN.test(hostname);
}
