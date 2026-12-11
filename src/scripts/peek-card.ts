import { peekDataKey, type PeekPreview, type PeekPreviews } from "../lib/peekPreview.ts";

let previewsRequest: Promise<PeekPreviews> | undefined;
let currentLink: HTMLAnchorElement | undefined;

/**
 * Fetches the post's previews once. A failed request resolves to no previews
 * and is forgotten, so the next link the reader shows interest in tries again.
 */
function loadPreviews(source: string) {
  previewsRequest ??= fetch(source)
    .then((response) => {
      if (!response.ok) {
        throw new Error(`Preview data request failed with HTTP ${response.status}`);
      }

      return response.json() as Promise<PeekPreviews>;
    })
    .catch((): PeekPreviews => {
      previewsRequest = undefined;
      return {};
    });

  return previewsRequest;
}

function setText(card: HTMLElement, selector: string, text: string | undefined) {
  const element = card.querySelector<HTMLElement>(selector);

  if (element) {
    // The text comes from another site, so it is set as text and never parsed as HTML.
    element.textContent = text ?? "";
    element.hidden = !text;
  }
}

function setImage(card: HTMLElement, image: PeekPreview["image"]) {
  const element = card.querySelector<HTMLImageElement>("[data-peek-image]");

  if (!element) {
    return;
  }

  // Removing the address first clears the previous link's picture, so it is
  // never shown beside this link's text while the new picture loads.
  element.removeAttribute("src");
  element.hidden = !image;

  if (image) {
    element.width = image.width;
    element.height = image.height;
    element.src = image.src;
  }
}

function fillCard(card: HTMLElement, preview: PeekPreview) {
  setImage(card, preview.image);
  setText(card, "[data-peek-site-name]", preview.siteName);
  setText(card, "[data-peek-title]", preview.title);
  setText(card, "[data-peek-description]", preview.description);
  card.dataset.state = "ready";
}

/** Starts fetching the previews before the card opens, so they are ready when it does. */
export function warmUp(card: HTMLElement) {
  const source = card.dataset.peekSrc;

  if (source) {
    void loadPreviews(source);
  }
}

/**
 * Fills the card with the preview for `link`. When the link turns out to have
 * no preview, the card is closed.
 */
export async function showPreview(card: HTMLElement, link: HTMLAnchorElement) {
  const source = card.dataset.peekSrc;
  const siteOrigin = card.dataset.peekSite;

  currentLink = link;

  const previews = source ? await loadPreviews(source) : {};
  const readerMovedToAnotherLink = currentLink !== link;

  if (readerMovedToAnotherLink) {
    return;
  }

  const siteOrigins = [location.origin, ...(siteOrigin ? [siteOrigin] : [])];
  const preview = previews[peekDataKey(new URL(link.href), siteOrigins)];

  if (preview) {
    fillCard(card, preview);
  } else if (card.matches(":popover-open")) {
    card.hidePopover();
  }
}
