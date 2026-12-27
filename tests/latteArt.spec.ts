import { expect, test } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";

import latteArt from "../scripts/latte-art/index.ts";
import { symbolNames } from "../scripts/latte-art/symbols.ts";

const size = { width: 1200, height: 630 };

// The saucer, in CSS pixels from the top left corner of the card.
const saucer = { x: 962, y: 315, radius: 285 };

async function openCard(browser: Browser, page: Page, card: Record<string, unknown>) {
  const { html } = await latteArt().render({
    card: { id: "card", eyebrow: "Scripting on Caffeine", ...card },
    size,
    deviceScaleFactor: 1,
    baseDir: ".",
    browser: async () => browser,
  });

  await page.setViewportSize(size);
  await page.setContent(html ?? "", { waitUntil: "load" });
}

/** Reads where each line of the title ended up. */
function getTitleLines(page: Page) {
  return page.getByRole("heading").evaluate((heading) => {
    const range = document.createRange();
    range.selectNodeContents(heading);

    return [...range.getClientRects()].map(({ top, right, bottom }) => ({ top, right, bottom }));
  });
}

const titles = {
  "the shortest": "What if...",
  "a typical": "Accessible Text Colour with the CSS contrast-color() Function",
  "the longest":
    "My Journey to the International Association of Accessibility Professionals (IAAP) Web Accessibility Specialist (WAS) Certification",
  "a long-worded": "Cleaner Temp Directory Cleanup in Node.js With mkdtempDisposable",
};

for (const [name, title] of Object.entries(titles)) {
  test(`${name} title stays clear of the saucer and the blog name`, async ({ browser, page }) => {
    await openCard(browser, page, { title });

    const lines = await getTitleLines(page);
    const siteName = await page.getByText("Scripting on Caffeine").boundingBox();

    expect(lines.length).toBeGreaterThan(0);

    for (const line of lines) {
      const verticalGap = Math.max(0, line.top - saucer.y, saucer.y - line.bottom);
      const halfChord = Math.sqrt(Math.max(0, saucer.radius ** 2 - verticalGap ** 2));

      expect(line.right).toBeLessThan(saucer.x - halfChord);
      expect(line.bottom).toBeLessThan(siteName?.y ?? 0);
    }
  });
}

test("a short title is set larger than a long one", async ({ browser, page }) => {
  const getTitleSize = async (title: string) => {
    await openCard(browser, page, { title });
    return page.getByRole("heading").evaluate((h1) => parseFloat(getComputedStyle(h1).fontSize));
  };

  const short = await getTitleSize(titles["the shortest"]);
  const long = await getTitleSize(titles["the longest"]);

  expect(short).toBeGreaterThan(200);
  expect(long).toBeGreaterThanOrEqual(60);
  expect(long).toBeLessThan(short);
});

test("the title uses the embedded font", async ({ browser, page }) => {
  await openCard(browser, page, { title: "What if..." });

  const loaded = await page.evaluate(() =>
    [...document.fonts].filter(({ status }) => status === "loaded").map(({ family }) => family),
  );

  expect(loaded.join()).toContain("Barlow Condensed");
  await expect(page.getByRole("heading")).toHaveCSS("font-family", /^"Barlow Condensed"/);
});

test("markup in a title is shown as text", async ({ browser, page }) => {
  await openCard(browser, page, { title: "The <search> element & friends" });

  await expect(page.getByRole("heading")).toHaveText("The <search> element & friends");
});

test("a title that cannot fit is refused by name", async ({ browser, page }) => {
  await expect(openCard(browser, page, { title: "A very long title. ".repeat(40) })).rejects.toThrow(
    /title of card "card" is too long/,
  );
});

test("every symbol gives a different cup, and the same one each time", async ({ browser, page }) => {
  // Paints every cup in turn, at one to two seconds each.
  test.slow();

  const paintCup = async (symbol: string) => {
    await openCard(browser, page, { title: "Cup", visual: { symbol } });
    const cup = page.locator("img");

    await expect(cup).toHaveJSProperty("naturalWidth", 1320);
    return cup.getAttribute("src");
  };

  const cups = [];

  for (const name of symbolNames) {
    cups.push(await paintCup(name));
  }

  expect(new Set(cups).size).toBe(symbolNames.length);
  expect(await paintCup("css")).toBe(cups[symbolNames.indexOf("css")]);
});
