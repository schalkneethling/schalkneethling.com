import { createCardDocument } from "./document.ts";
import type { CardText } from "./document.ts";
import type { Page } from "./index.ts";

/**
 * Runs in Chromium, so it cannot use anything from outside its own body.
 *
 * Only the browser knows how wide the words are and where the lines break, so
 * this tries the sizes from large to small. It returns null when no size fits.
 */
async function measureInPage() {
  const largest = 260;
  const smallest = 40;
  const step = 2;
  const lineHeight = 0.98;
  const area = { top: 48, left: 56, right: 1140, bottom: 518 };
  // The saucer, plus room to breathe.
  const saucer = { x: 962, y: 315, radius: 300 };
  // A slightly smaller size may win when its lines are more even.
  const smallestShareOfLargestFit = 0.92;

  const title = document.querySelector("h1");

  if (!title) {
    throw new Error("The card has no title to measure.");
  }

  const text = document.createRange();
  text.selectNodeContents(title);
  await document.fonts.load('600 40px "Barlow Condensed"', title.textContent ?? "");

  function touchesSaucer({ top, right, bottom }: DOMRect) {
    const verticalGap = Math.max(0, top - saucer.y, saucer.y - bottom);

    if (verticalGap >= saucer.radius) {
      return false;
    }

    return right > saucer.x - Math.sqrt(saucer.radius ** 2 - verticalGap ** 2);
  }

  function isInsideArea(rect: DOMRect) {
    return rect.bottom <= area.bottom && rect.right <= area.right && !touchesSaucer(rect);
  }

  // A word that is too long for the space next to the saucer drops below it,
  // and leaves a hole between two lines or above the first one.
  function hasGap(rects: DOMRect[], titleSize: number) {
    const lineStep = titleSize * lineHeight;
    const bottoms = [...new Set(rects.map(({ bottom }) => Math.round(bottom)))];
    bottoms.sort((a, b) => a - b);

    const startsTooLow = bottoms[0] >= area.top + lineStep * 1.4;
    const hasHole = bottoms.some(
      (bottom, index) => index > 0 && bottom - bottoms[index - 1] > lineStep * 1.2,
    );

    return startsTooLow || hasHole;
  }

  // 0 when all lines are equally long, and higher the more ragged they are.
  function getRaggedness(rects: DOMRect[]) {
    const lines: { bottom: number; right: number }[] = [];

    for (const { bottom, right, height } of rects) {
      const line = lines.find((other) => Math.abs(other.bottom - bottom) < height * 0.4);

      if (line) {
        line.right = Math.max(line.right, right);
      } else {
        lines.push({ bottom, right });
      }
    }

    const widths = lines.map(({ right }) => right - area.left);
    const widest = Math.max(...widths);

    return widths.reduce((total, width) => total + (1 - width / widest) ** 2, 0);
  }

  let largestFit: number | undefined;
  let best: { titleSize: number; raggedness: number } | undefined;

  for (let titleSize = largest; titleSize >= smallest; titleSize -= step) {
    if (largestFit !== undefined && titleSize < largestFit * smallestShareOfLargestFit) {
      break;
    }

    document.documentElement.style.setProperty("--card-title-size", `${titleSize}px`);
    const rects = [...text.getClientRects()];

    if (!rects.every(isInsideArea) || hasGap(rects, titleSize)) {
      continue;
    }

    largestFit ??= titleSize;
    const raggedness = getRaggedness(rects);

    if (!best || raggedness < best.raggedness - 0.02) {
      best = { titleSize, raggedness };
    }
  }

  return best?.titleSize ?? null;
}

/** Finds the title size in CSS pixels, or null when the title is too long for the card. */
export async function fitTitle(page: Page, text: CardText) {
  await page.setContent(createCardDocument({ ...text, titleSize: 40 }), { waitUntil: "load" });

  return page.evaluate(measureInPage);
}
