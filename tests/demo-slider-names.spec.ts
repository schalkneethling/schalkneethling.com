import { expect, test } from "@playwright/test";

/** The post that hosts the registered custom properties demos. */
const POST_PATH = "/posts/registered-custom-properties-the-details-of-atproperty-that-caught-me-out/";

/**
 * Each slider's label also wraps an output that shows the current value. A
 * label without `for` names its first labelable descendant, which would be the
 * output, and leave the slider without an accessible name.
 */
const SLIDERS = [
  { demo: "unit-resolution-demo", name: /^Section font size/, key: "End", valueAfterKey: "32px" },
  { demo: "unit-resolution-demo", name: /^Gap value/, key: "End", valueAfterKey: "2.5em" },
  { demo: "gradient-dial-demo", name: /^Target angle/, key: "Home", valueAfterKey: "45deg" },
  { demo: "gradient-dial-demo", name: /^Duration/, key: "End", valueAfterKey: "2.0s" },
] as const;

test.beforeEach(async ({ page }) => {
  await page.goto(POST_PATH);
});

for (const slider of SLIDERS) {
  test(`${slider.demo}: the slider is named ${slider.name} and its output follows it`, async ({
    page,
  }) => {
    const demo = page.locator(slider.demo);
    const input = demo.getByRole("slider", { name: slider.name });

    await expect(input).toBeVisible();

    await input.focus();
    await page.keyboard.press(slider.key);

    await expect(demo.getByRole("status").filter({ hasText: slider.valueAfterKey })).toBeVisible();
  });
}

test("clicking a label's text moves focus to its slider", async ({ page }) => {
  const demo = page.locator("unit-resolution-demo");

  await demo.getByText("Section font size", { exact: false }).first().click();

  await expect(demo.getByRole("slider", { name: /^Section font size/ })).toBeFocused();
});
