import { expect, test } from "@playwright/test";

/**
 * A post that links to two other posts on this site and to pages on other
 * sites. "Part 1" links to a post and "Structure your Figma file for better code" links to a page on another site.
 */
const POST_PATH = "/posts/part-2-organising-reference-materials-for-ai-agent-sessions/";
const LINKED_POST_TITLE = "Part 1: Structuring Feature Specifications for AI Agents";
const EXTERNAL_LINK_NAME = "Structure your Figma file for better code";
const EXTERNAL_LINK_HOST = "developers.figma.com";
const EXTERNAL_LINK_ADDRESS = `https://${EXTERNAL_LINK_HOST}/docs/figma-mcp-server/structure-figma-file/`;
const LINK_WITH_PICTURE_NAME = "How to structure Figma files for MCP and AI-powered code generation";
const LINK_WITH_PICTURE_ADDRESS = "https://blog.logrocket.com/ux-design/design-to-code-with-figma-mcp/";
const PREVIEWS_PATH = "/peek/part-2-organising-reference-materials-for-ai-agent-sessions.json";

test.beforeEach(async ({ page }) => {
  await page.goto(POST_PATH);

  // Peek is built on the interestfor attribute. If this browser lacks it the
  // tests below cannot say anything, so fail loudly instead of passing vacuously.
  const supportsInterest = await page.evaluate(
    () => "interestForElement" in HTMLAnchorElement.prototype,
  );

  expect(supportsInterest, "this browser must support the interestfor attribute").toBe(true);
});

test("hovering a link with a preview opens the card with that page's details", async ({ page }) => {
  const link = page.getByRole("link", { exact: true, name: "Part 1" });
  const card = page.locator("#peek-card");

  await expect(card).toBeHidden();
  await link.hover();

  await expect(card).toBeVisible();
  await expect(card.locator("[data-peek-title]")).toHaveText(LINKED_POST_TITLE);
  await expect(card.locator("[data-peek-site-name]")).toHaveText("Scripting on Caffeine");
  await expect(card.locator("[data-peek-description]")).not.toBeEmpty();
});

test("the card is an article whose heading is the linked page's title", async ({ page }) => {
  const card = page.locator("#peek-card");

  await page.getByRole("link", { exact: true, name: "Part 1" }).hover();
  await expect(card).toBeVisible();

  const article = card.getByRole("article");

  await expect(article.getByRole("heading", { level: 4 })).toHaveText(LINKED_POST_TITLE);
  await expect(article.locator("hgroup")).toContainText("Scripting on Caffeine");
});

test("hovering a link to another site opens the card with the cached details", async ({ page }) => {
  const externalRequests: string[] = [];

  page.on("request", (request) => {
    if (new URL(request.url()).hostname === EXTERNAL_LINK_HOST) {
      externalRequests.push(request.url());
    }
  });

  // The expected text is read from the post's preview data, not written here,
  // so a monthly cache refresh that picks up a changed title cannot break this test.
  const previews = await (await page.request.get(PREVIEWS_PATH)).json();
  const preview = previews[EXTERNAL_LINK_ADDRESS];
  const card = page.locator("#peek-card");

  expect(preview?.title, "the cache must hold a preview for this link").toBeTruthy();
  await page.getByRole("link", { exact: true, name: EXTERNAL_LINK_NAME }).hover();

  await expect(card).toBeVisible();
  await expect(card.locator("[data-peek-title]")).toHaveText(preview.title);
  await expect(card.locator("[data-peek-site-name]")).toHaveText(preview.siteName);
  // The preview comes from the committed cache, so hovering never contacts the other site.
  expect(externalRequests).toHaveLength(0);
});

test("a preview with a picture shows this site's stored copy of it", async ({ page }) => {
  const requestedHosts = new Set<string>();

  page.on("request", (request) => requestedHosts.add(new URL(request.url()).hostname));

  const previews = await (await page.request.get(PREVIEWS_PATH)).json();
  const preview = previews[LINK_WITH_PICTURE_ADDRESS];
  const image = page.locator("#peek-card [data-peek-image]");

  expect(preview?.image?.src, "the cache must hold a picture for this link").toMatch(
    /^\/peek-images\/[0-9a-f]{16}\.avif$/u,
  );
  requestedHosts.clear();
  await page.getByRole("link", { exact: true, name: LINK_WITH_PICTURE_NAME }).hover();

  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute("src", preview.image.src);
  await expect(image).toHaveAttribute("alt", "");
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBe(preview.image.width);
  expect([...requestedHosts]).toEqual(["localhost"]);

  // A link to a post has no picture, so the previous link's picture must not stay.
  await page.getByRole("link", { exact: true, name: "Part 3" }).first().hover();
  await expect(page.locator("#peek-card [data-peek-title]")).toContainText("Part 3");
  await expect(image).toBeHidden();
});

test("moving from one link to another replaces the preview", async ({ page }) => {
  const card = page.locator("#peek-card");

  await page.getByRole("link", { exact: true, name: "Part 1" }).hover();
  await expect(card.locator("[data-peek-title]")).toHaveText(LINKED_POST_TITLE);

  await page.getByRole("link", { exact: true, name: EXTERNAL_LINK_NAME }).hover();
  await expect(card.locator("[data-peek-title]")).not.toHaveText(LINKED_POST_TITLE);
  await expect(card.locator("[data-peek-title]")).not.toBeEmpty();
  await expect(card).toBeVisible();
});

test("the card stays open while the pointer is on it and closes when it leaves", async ({ page }) => {
  const link = page.getByRole("link", { exact: true, name: "Part 1" });
  const card = page.locator("#peek-card");

  await link.hover();
  await expect(card).toBeVisible();

  await card.hover();
  await page.waitForTimeout(1000);
  await expect(card).toBeVisible();

  await page.getByRole("heading", { level: 1 }).hover();
  await expect(card).toBeHidden();
});

test("keyboard focus opens the card and Escape closes it without moving focus", async ({ page }) => {
  const link = page.getByRole("link", { exact: true, name: "Part 1" });
  const card = page.locator("#peek-card");

  await link.focus();
  await expect(card).toBeVisible();
  await expect(card.locator("[data-peek-title]")).toHaveText(LINKED_POST_TITLE);

  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  await expect(link).toBeFocused();
});

test("the card does not change the link or take focus", async ({ page }) => {
  const link = page.getByRole("link", { exact: true, name: "Part 1" });

  await link.focus();
  await expect(page.locator("#peek-card")).toBeVisible();

  await expect(link).toHaveAccessibleName("Part 1");
  await expect(link).toHaveAttribute(
    "href",
    "/posts/structuring-feature-specifications-for-ai-agents/",
  );
  await expect(page.locator("#peek-card :focus")).toHaveCount(0);
});

test("the preview data is only requested once the reader shows interest in a link", async ({ page }) => {
  const previewRequests: string[] = [];

  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/peek/")) {
      previewRequests.push(request.url());
    }
  });

  await page.reload();
  await page.getByRole("heading", { level: 1 }).hover();
  expect(previewRequests).toHaveLength(0);

  await page.getByRole("link", { exact: true, name: "Part 1" }).hover();
  await expect(page.locator("#peek-card")).toBeVisible();
  expect(previewRequests).toHaveLength(1);
});

test("a failed preview data request is tried again", async ({ page }) => {
  let requests = 0;

  // The first request is made when the pointer reaches the link, and it fails.
  // The second is made when the card opens, and it goes through.
  await page.route("**/peek/*.json", async (route) => {
    requests += 1;

    if (requests === 1) {
      await route.abort();
    } else {
      await route.continue();
    }
  });

  const card = page.locator("#peek-card");

  await page.getByRole("link", { exact: true, name: "Part 1" }).hover();

  await expect(card).toBeVisible();
  await expect(card.locator("[data-peek-title]")).toHaveText(LINKED_POST_TITLE);
  expect(requests).toBe(2);
});

test("a device without hover gets no card", async ({ baseURL, browser }) => {
  // A context made by hand does not inherit the configured base address.
  const context = await browser.newContext({ baseURL, hasTouch: true, isMobile: true });
  const page = await context.newPage();

  await page.goto(POST_PATH);
  expect(await page.evaluate(() => window.matchMedia("(hover: none)").matches)).toBe(true);
  await page.getByRole("link", { exact: true, name: "Part 1" }).focus();
  await page.waitForTimeout(1500);

  await expect(page.locator("#peek-card")).toBeHidden();
  await context.close();
});

/**
 * Reads the offset the card's surface starts its slide from, in pixels. A
 * negative offset starts above the card's resting place and a positive one
 * below it.
 */
async function readSlideOffset(page: import("@playwright/test").Page) {
  return page.locator("#peek-card .peek-card-surface").evaluate((surface) => {
    const probe = document.createElement("span");

    probe.style.translate = "0 var(--peek-slide-from)";
    surface.append(probe);

    const [, offset = "0"] = getComputedStyle(probe).translate.split(" ");

    probe.remove();
    return Number.parseFloat(offset);
  });
}

test.describe("the card's motion", () => {
  test("the card slides out from the link, whichever side of the link it opens on", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });

    const link = page.getByRole("link", { exact: true, name: LINK_WITH_PICTURE_NAME });
    const card = page.locator("#peek-card");
    const edges = async () => {
      const linkBox = await link.boundingBox();
      const cardBox = await card.boundingBox();

      if (!linkBox || !cardBox) {
        throw new Error("the link and the open card must both be on screen");
      }

      return {
        cardBottom: cardBox.y + cardBox.height,
        cardTop: cardBox.y,
        linkBottom: linkBox.y + linkBox.height,
        linkTop: linkBox.y,
      };
    };

    // With room below the link, the card opens below it and starts higher up.
    await link.evaluate((element) => element.scrollIntoView({ block: "start" }));
    await link.hover();
    await expect(card).toBeVisible();

    const below = await edges();

    expect(below.cardTop).toBeGreaterThanOrEqual(below.linkBottom);
    expect(await readSlideOffset(page)).toBeLessThan(0);

    await page.mouse.move(0, 0);
    await expect(card).toBeHidden();

    // Without room below, the browser puts the card above and it starts lower down.
    // The pointer is moved by hand here, because hover() may scroll the link
    // back to the middle of the viewport.
    await link.evaluate((element) => {
      const roomBelowLink = 120;
      const distance = element.getBoundingClientRect().bottom - (window.innerHeight - roomBelowLink);

      window.scrollBy({ behavior: "instant", top: distance });
    });

    const [firstLine] = await link.evaluate((element) =>
      [...element.getClientRects()].map(({ x, y, width, height }) => ({ x, y, width, height })),
    );

    await page.mouse.move(firstLine.x + firstLine.width / 2, firstLine.y + firstLine.height / 2);
    await expect(card).toBeVisible();

    const above = await edges();

    expect(above.cardBottom).toBeLessThanOrEqual(above.linkTop);
    expect(await readSlideOffset(page)).toBeGreaterThan(0);
  });

  test("the card fades and settles into place when motion is welcome", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });

    const card = page.locator("#peek-card");
    const surface = card.locator(".peek-card-surface");

    await expect(surface).not.toHaveCSS("transition-duration", "0s");
    await page.getByRole("link", { exact: true, name: "Part 1" }).hover();

    await expect(card).toHaveCSS("opacity", "1");
    await expect(surface).toHaveCSS("scale", "1");
    await expect(surface).toHaveCSS("translate", "0px");
  });

  test("the card does not move for a reader who asked for reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });

    const card = page.locator("#peek-card");
    const surface = card.locator(".peek-card-surface");

    await expect(card).toHaveCSS("transition-duration", "0s");
    await expect(surface).toHaveCSS("transition-duration", "0s");
    await expect(surface).toHaveCSS("scale", "none");
    await expect(surface).toHaveCSS("translate", "none");

    await page.getByRole("link", { exact: true, name: "Part 1" }).hover();
    await expect(card).toBeVisible();
  });
});
