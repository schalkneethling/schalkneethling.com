import sharp from "sharp";
import { describe, expect, it } from "vitest";

import type { PeekCacheEntry } from "../src/lib/peekCache";
import { imageFileName, needsImage, processImage } from "../src/lib/peekImages";

function png(width: number, height: number) {
  return sharp({ create: { width, height, channels: 3, background: "#014f86" } })
    .png()
    .toBuffer();
}

describe("imageFileName", () => {
  it("gives equal bytes the same name and different bytes a different name", () => {
    const bytes = new Uint8Array([1, 2, 3]);

    expect(imageFileName(bytes)).toMatch(/^[0-9a-f]{16}\.avif$/u);
    expect(imageFileName(bytes)).toBe(imageFileName(new Uint8Array([1, 2, 3])));
    expect(imageFileName(bytes)).not.toBe(imageFileName(new Uint8Array([1, 2, 4])));
  });
});

describe("needsImage", () => {
  const image = { file: "0123456789abcdef.avif", width: 640, height: 336 };
  const withAddress: PeekCacheEntry = { status: "ok", imageUrl: "https://a.dev/card.png" };

  it("is true for a loaded page that names an image and has none stored", () => {
    expect(needsImage(withAddress, false)).toBe(true);
  });

  it("is false once an image is stored, unless images are being refreshed", () => {
    expect(needsImage({ ...withAddress, image }, false)).toBe(false);
    expect(needsImage({ ...withAddress, image }, true)).toBe(true);
  });

  it.each([
    ["a page that names no image", { status: "ok" }],
    ["a dead page", { status: "dead", imageUrl: "https://a.dev/card.png" }],
  ] as const)("is false for %s", (_case, entry) => {
    expect(needsImage(entry, true)).toBe(false);
  });
});

describe("processImage", () => {
  it("resizes a wide image to 640 pixels and encodes it as AVIF", async () => {
    const source = await png(1200, 630);
    const { image, data } = await processImage(source);

    expect(image).toEqual({ file: imageFileName(source), width: 640, height: 336 });
    expect(await sharp(data).metadata()).toMatchObject({ format: "heif", width: 640, height: 336 });
    expect(data.byteLength).toBeLessThan(source.byteLength + 2048);
  });

  it("does not enlarge a narrow image", async () => {
    const { image } = await processImage(await png(300, 200));

    expect(image).toMatchObject({ width: 300, height: 200 });
  });

  it("rejects bytes that are not an image", async () => {
    await expect(processImage(new TextEncoder().encode("<html></html>"))).rejects.toThrow();
  });
});
