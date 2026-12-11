import { createHash } from "node:crypto";

import sharp from "sharp";

import type { PeekCacheEntry, PeekImage } from "./peekCache.ts";

export { PEEK_IMAGE_DIRECTORY } from "./peekCache.ts";

/** The width preview images are resized to. The card is at most 352 pixels wide, so this covers 2x screens. */
export const PEEK_IMAGE_WIDTH = 640;

const AVIF_QUALITY = 50;
const HASH_LENGTH = 16;

export type ProcessedImage = {
  readonly image: PeekImage;
  readonly data: Buffer;
};

/**
 * Names an image file after a hash of the bytes it was made from. Two links
 * whose pages share one preview image therefore share one file.
 */
export function imageFileName(sourceBytes: Uint8Array) {
  const hash = createHash("sha256").update(sourceBytes).digest("hex").slice(0, HASH_LENGTH);

  return `${hash}.avif`;
}

/**
 * Whether the refresh should download an image for `entry`.
 *
 * An image is fetched once per link. A link that already has one keeps it,
 * even when its page now names a different image address, because some sites
 * (GitHub among them) change that address every time the picture is redrawn.
 * Pass `refreshImages` to replace existing images anyway.
 */
export function needsImage(entry: PeekCacheEntry, refreshImages: boolean) {
  const canShowImage = entry.status === "ok" && entry.imageUrl !== undefined;
  const alreadyHasImage = entry.image !== undefined;

  return canShowImage && (refreshImages || !alreadyHasImage);
}

/**
 * Resizes a downloaded image to `PEEK_IMAGE_WIDTH` and encodes it as AVIF.
 * An image narrower than that keeps its size. Re-encoding also drops any
 * metadata the original carried.
 *
 * @throws When the bytes are not an image that sharp can decode.
 */
export async function processImage(sourceBytes: Uint8Array): Promise<ProcessedImage> {
  const { data, info } = await sharp(sourceBytes)
    .resize({ width: PEEK_IMAGE_WIDTH, withoutEnlargement: true })
    .avif({ quality: AVIF_QUALITY })
    .toBuffer({ resolveWithObject: true });

  return {
    image: { file: imageFileName(sourceBytes), width: info.width, height: info.height },
    data,
  };
}
