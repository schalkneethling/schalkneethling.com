import { describe, expect, it } from "vitest";
import {
  BREAKS,
  normalizeRepository,
  runProperties,
  schemaAccepts,
  showValue,
} from "../src/components/demos/fast-check/repositoryProperties";
import type { BreakId, PropertyId } from "../src/components/demos/fast-check/repositoryProperties";

// A fixed seed keeps these runs repeatable. The demo itself uses a new seed per run.
const SEED = 1234;

function failingProperties(codeBreak: BreakId): PropertyId[] {
  return runProperties({ codeBreak, slashGenerator: "valid-parts", seed: SEED })
    .filter((result) => !result.passed)
    .map((result) => result.id);
}

describe("the repository model", () => {
  it("trims and accepts an owner/name value", () => {
    expect(normalizeRepository("\u00a0octo/repo\t", "none")).toBe("octo/repo");
  });

  it("refuses a value without an owner", () => {
    expect(() => normalizeRepository("/repo", "none")).toThrow("repository must use owner/name");
  });

  it("lets the schema accept whitespace around the value unless that break is chosen", () => {
    expect(schemaAccepts(" octo/repo ", "none")).toBe(true);
    expect(schemaAccepts(" octo/repo ", "schema-whitespace")).toBe(false);
  });
});

describe("runProperties", () => {
  it("passes every property when nothing is broken", () => {
    expect(failingProperties("none")).toEqual([]);
  });

  // The failing properties for the first three breaks match the table in the post.
  it.each<[BreakId, PropertyId[]]>([
    ["no-trim", ["trimmed", "idempotent", "schema-parity"]],
    ["empty-owner", ["invalid-part"]],
    ["schema-whitespace", ["schema-parity"]],
    ["extra-slashes", ["slashes"]],
  ])("with the %s break, fails %j", (codeBreak, expected) => {
    expect(failingProperties(codeBreak)).toEqual(expected);
  });

  it("shrinks each break to the counterexample the post reports", () => {
    const shrunk = (codeBreak: BreakId, id: PropertyId) => {
      const result = runProperties({ codeBreak, slashGenerator: "valid-parts", seed: SEED }).find(
        (candidate) => candidate.id === id,
      );
      return result?.shrinkSteps.at(-1);
    };

    // One tab is the smallest whitespace. Whether it shrinks to the front or
    // the back depends on the seed, and both are minimal.
    const oneTab = ["A/A\t", "\tA/A"];
    expect(oneTab).toContain(shrunk("no-trim", "trimmed"));
    expect(shrunk("empty-owner", "invalid-part")).toBe("/A");
    expect(oneTab).toContain(shrunk("schema-whitespace", "schema-parity"));
    expect(shrunk("extra-slashes", "slashes")).toBe("A/A/A");
  });

  it("records every failure from the first to the shrunk one", () => {
    const [trimmed] = runProperties({ codeBreak: "no-trim", slashGenerator: "valid-parts", seed: SEED });
    expect(trimmed.shrinkSteps).toHaveLength(trimmed.numShrinks + 1);
  });

  it("catches extra slashes far less often with random parts than with valid parts", () => {
    const caught = (slashGenerator: "random-parts" | "valid-parts") =>
      Array.from({ length: 20 }, (_, index) =>
        runProperties({ codeBreak: "extra-slashes", slashGenerator, seed: index + 1 }).find(
          (result) => result.id === "slashes",
        ),
      ).filter((result) => result && !result.passed).length;

    expect(caught("valid-parts")).toBe(20);
    expect(caught("random-parts")).toBeLessThan(10);
  });

  it("offers one break per row of the post's table, plus no break and extra slashes", () => {
    expect(BREAKS.map((codeBreak) => codeBreak.id)).toEqual([
      "none",
      "no-trim",
      "empty-owner",
      "schema-whitespace",
      "extra-slashes",
    ]);
  });
});

describe("showValue", () => {
  it("escapes whitespace and characters outside printable ASCII", () => {
    expect(showValue("A/A\t")).toBe('"A/A\\t"');
    expect(showValue("\u00a0a\ufeff")).toBe('"\\u00a0a\\ufeff"');
    expect(showValue('a"b\\')).toBe('"a\\"b\\\\"');
  });
});

describe("seeds", () => {
  it("uses one seed for every property in a run", () => {
    const seeds = new Set(
      runProperties({ codeBreak: "none", slashGenerator: "valid-parts" }).map((result) => result.seed),
    );
    expect(seeds.size).toBe(1);
  });
});
