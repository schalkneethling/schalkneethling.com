import { createRequire } from "node:module";

import { expect, it } from "vitest";

const require = createRequire(import.meta.url);

// The Open Graph card generator uses playwright, and the browser tests use
// @playwright/test, which depends on one exact version of playwright. When the
// two differ, Playwright refuses to run the tests.
it("installs the same Playwright for the card generator and the browser tests", () => {
  const generatorPlaywright = require("playwright/package.json");
  const testRunner = require("@playwright/test/package.json");

  expect(generatorPlaywright.version).toBe(testRunner.dependencies.playwright);
});
