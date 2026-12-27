import { expect, test } from "@playwright/test";

const altSelectors = ['meta[property="og:image:alt"]', 'meta[name="twitter:image:alt"]'];

test("a post describes its social card", async ({ page }) => {
  await page.goto("/posts/css-transforms-and-the-matrix/");

  for (const selector of altSelectors) {
    await expect(page.locator(selector)).toHaveAttribute(
      "content",
      "“CSS Transforms and the Matrix” next to a cup of coffee with a pair of curly braces drawn in the milk.",
    );
  }
});

test("a page with the general social image has no description of a card", async ({ page }) => {
  await page.goto("/");

  await expect(page.locator('meta[property="og:image"]')).toHaveCount(1);

  for (const selector of altSelectors) {
    await expect(page.locator(selector)).toHaveCount(0);
  }
});
