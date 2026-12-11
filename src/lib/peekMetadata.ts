import { DOMParser } from "linkedom";

export const PEEK_TITLE_MAX_LENGTH = 120;
export const PEEK_DESCRIPTION_MAX_LENGTH = 240;
export const PEEK_SITE_NAME_MAX_LENGTH = 60;

const ELLIPSIS = "…";

/**
 * What a Peek preview card can show for one linked page. Every field is
 * optional because the linked page decides which metadata it publishes. The
 * text fields come from a third party: render them as text, never as HTML.
 */
export type PeekMetadata = {
  readonly title?: string;
  readonly description?: string;
  readonly siteName?: string;
  readonly imageUrl?: string;
};

type MetaElement = {
  getAttribute(name: string): string | null;
};

function collapseWhitespace(value: string) {
  return value.replace(/\s+/gu, " ").trim();
}

/**
 * Shortens `value` to at most `maxLength` characters, ending in an ellipsis
 * when something was cut. It counts code points, not UTF-16 code units, so it
 * never cuts an emoji in half.
 */
export function capLength(value: string, maxLength: number) {
  const characters = Array.from(value);

  if (maxLength <= 0) {
    return "";
  }

  if (characters.length <= maxLength) {
    return value;
  }

  const kept = characters.slice(0, maxLength - 1).join("").trimEnd();
  return `${kept}${ELLIPSIS}`;
}

function cleanText(value: string | null | undefined, maxLength: number) {
  const collapsed = collapseWhitespace(value ?? "");
  return collapsed ? capLength(collapsed, maxLength) : undefined;
}

/**
 * Maps each meta tag's key to its content. The key is the `property`
 * attribute, or the `name` attribute when `property` is absent, because some
 * sites (MDN among them) write `<meta name="og:image">`. The first tag with
 * non-empty content wins, so an empty duplicate cannot hide a real value.
 * Content is stored as written, apart from surrounding whitespace, because
 * collapsing the whitespace inside an image address would change the address.
 */
function readMetaTags(metaElements: Iterable<MetaElement>) {
  const tags = new Map<string, string>();

  for (const element of metaElements) {
    const key = (element.getAttribute("property") ?? element.getAttribute("name"))
      ?.trim()
      .toLowerCase();
    const content = (element.getAttribute("content") ?? "").trim();

    if (key && content && !tags.has(key)) {
      tags.set(key, content);
    }
  }

  return tags;
}

/**
 * Resolves the image address against the page it came from and returns it
 * only when the result is an http or https URL. That rejects `data:`,
 * `javascript:`, and malformed values.
 */
function resolveImageUrl(candidate: string | undefined, pageUrl: string) {
  if (!candidate) {
    return undefined;
  }

  let resolved: URL;

  try {
    resolved = new URL(candidate, pageUrl);
  } catch {
    return undefined;
  }

  const isWebUrl = resolved.protocol === "https:" || resolved.protocol === "http:";
  return isWebUrl ? resolved.href : undefined;
}

/**
 * Extracts Peek preview metadata from a page's HTML. Open Graph tags are
 * preferred; the title falls back to `<title>` and the description falls back
 * to `<meta name="description">`.
 *
 * @param html The page's HTML source.
 * @param pageUrl The address the HTML was fetched from, used to resolve a
 * relative image address.
 */
export function extractPeekMetadata(html: string, pageUrl: string): PeekMetadata {
  const document = new DOMParser().parseFromString(html, "text/html");
  const tags = readMetaTags(document.querySelectorAll("meta"));

  const title = cleanText(
    tags.get("og:title") ?? document.querySelector("title")?.textContent,
    PEEK_TITLE_MAX_LENGTH,
  );
  const description = cleanText(
    tags.get("og:description") ?? tags.get("description"),
    PEEK_DESCRIPTION_MAX_LENGTH,
  );
  const siteName = cleanText(tags.get("og:site_name"), PEEK_SITE_NAME_MAX_LENGTH);
  const imageUrl = resolveImageUrl(tags.get("og:image"), pageUrl);

  return {
    ...(title && { title }),
    ...(description && { description }),
    ...(siteName && { siteName }),
    ...(imageUrl && { imageUrl }),
  };
}
