/**
 * The parts of Peek that the build and the browser share. This module must
 * stay free of Node.js imports, because the browser script imports it.
 */

/** The `id` of the one preview card on a post page, which every link with a preview points at. */
export const PEEK_CARD_ID = "peek-card";

/** A preview image served by this site. */
export type PeekPreviewImage = {
  /** The image's path on this site, such as `/peek-images/0123456789abcdef.avif`. */
  readonly src: string;
  readonly width: number;
  readonly height: number;
};

/** What the preview card shows for one link. */
export type PeekPreview = {
  readonly title: string;
  readonly description?: string;
  readonly siteName?: string;
  readonly image?: PeekPreviewImage;
};

/** A post's previews, keyed by `peekDataKey`. */
export type PeekPreviews = Readonly<Record<string, PeekPreview>>;

/**
 * The key a link's preview is stored under in a post's preview data.
 *
 * A link to this site is keyed by its path, so the same data works on the
 * production site, a deploy preview, and localhost. A link to another site is
 * keyed by its full address. The fragment is dropped in both cases, because
 * links to different sections of one page share that page's preview.
 *
 * @param url The link's absolute address.
 * @param siteOrigins Every origin that counts as this site, for example
 * `https://schalkneethling.com` and, in the browser, `location.origin`.
 */
export function peekDataKey(url: URL, siteOrigins: readonly string[]) {
  const isSiteLink = siteOrigins.includes(url.origin);

  if (!isSiteLink) {
    const withoutFragment = new URL(url);

    withoutFragment.hash = "";
    return withoutFragment.href;
  }

  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/u, "") : url.pathname;
  return `${path}${url.search}`;
}
