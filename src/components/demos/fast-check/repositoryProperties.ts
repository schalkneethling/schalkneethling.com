/**
 * The model behind the "Break the code" demo in the post about property-based
 * tests with fast-check. It is a small stand-in for Calavera's repository
 * option, not Calavera's code: a core that trims and validates an owner/name
 * value, a declared schema that must accept everything the core accepts, and
 * the properties the post describes.
 *
 * Each break changes the model in exactly one way, matching the breaks in the
 * post, so the reader can see which property notices it and what the shrunk
 * counterexample is.
 */
import { array, check, constantFrom, oneof, property, string, tuple, VerbosityLevel } from "fast-check";
import type { Arbitrary } from "fast-check";

/** The characters an owner or a name may contain. */
const NAME_CHARACTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_.-";

/**
 * The 25 code points String.prototype.trim removes. The tab comes first
 * because fast-check shrinks a constantFrom value toward the first entry.
 */
export const TRIMMED_WHITESPACE = [
  "\t", "\n", "\v", "\f", "\r", " ", "\u00a0", "\u1680",
  "\u2000", "\u2001", "\u2002", "\u2003", "\u2004", "\u2005", "\u2006", "\u2007",
  "\u2008", "\u2009", "\u200a", "\u2028", "\u2029", "\u202f", "\u205f", "\u3000",
  "\ufeff",
];

/** Characters outside NAME_CHARACTERS, used to build values the core must refuse. */
const OUTSIDE_CHARACTERS = ["#", "@", "!", "?", "+", "~"];

export type BreakId = "none" | "no-trim" | "empty-owner" | "schema-whitespace" | "extra-slashes";

export interface CodeBreak {
  id: BreakId;
  label: string;
  /** The change, described the way the post's table describes it. */
  description: string;
}

export const BREAKS: CodeBreak[] = [
  { id: "none", label: "No break", description: "The code as written. Every property should pass." },
  { id: "no-trim", label: "Helper no longer trims", description: "The string helper no longer trims." },
  {
    id: "empty-owner",
    label: "Pattern allows an empty owner",
    description: "The repository pattern allows an empty owner.",
  },
  {
    id: "schema-whitespace",
    label: "Schema refuses whitespace",
    description: "The schema no longer allows whitespace around the repository.",
  },
  {
    id: "extra-slashes",
    label: "Pattern allows extra slashes",
    description: "The repository pattern accepts more than one slash, such as a/b/c.",
  },
];

const PART = "[A-Za-z0-9_.-]";

const PATTERNS = {
  repository: new RegExp(`^${PART}+/${PART}+$`),
  emptyOwner: new RegExp(`^${PART}*/${PART}+$`),
  extraSlashes: new RegExp(`^${PART}+(?:/${PART}+)+$`),
  // JavaScript's \s matches the same code points that trim removes.
  schema: new RegExp(`^\\s*${PART}+/${PART}+\\s*$`),
  schemaWithoutWhitespace: new RegExp(`^${PART}+/${PART}+$`),
};

function corePattern(codeBreak: BreakId): RegExp {
  if (codeBreak === "empty-owner") {
    return PATTERNS.emptyOwner;
  }
  if (codeBreak === "extra-slashes") {
    return PATTERNS.extraSlashes;
  }
  return PATTERNS.repository;
}

/**
 * The core: trims the value and returns it, or throws when it is not an
 * owner/name pair.
 */
export function normalizeRepository(value: string, codeBreak: BreakId): string {
  const trimmed = codeBreak === "no-trim" ? value : value.trim();
  if (!corePattern(codeBreak).test(trimmed)) {
    throw new Error("repository must use owner/name");
  }
  return trimmed;
}

/** The declared schema, which must accept every value the core accepts. */
export function schemaAccepts(value: string, codeBreak: BreakId): boolean {
  const pattern = codeBreak === "schema-whitespace" ? PATTERNS.schemaWithoutWhitespace : PATTERNS.schema;
  return pattern.test(value);
}

function isRefused(value: string, codeBreak: BreakId): boolean {
  try {
    normalizeRepository(value, codeBreak);
    return false;
  } catch {
    return true;
  }
}

const namePart = string({ unit: constantFrom(...NAME_CHARACTERS), minLength: 1 });
const whitespace = string({ unit: constantFrom(...TRIMMED_WHITESPACE) });
const ownerAndName = tuple(namePart, namePart).map(([owner, name]) => `${owner}/${name}`);
const padded = tuple(whitespace, ownerAndName, whitespace).map(
  ([before, repository, after]) => `${before}${repository}${after}`,
);

/** Values with one empty part, or with one character the pattern does not allow. */
const invalidPart = oneof(
  namePart.map((name) => `/${name}`),
  namePart.map((owner) => `${owner}/`),
  tuple(namePart, constantFrom(...OUTSIDE_CHARACTERS), namePart).map(
    ([owner, character, name]) => `${owner}${character}/${name}`,
  ),
);

export type SlashGenerator = "random-parts" | "valid-parts";

export const SLASH_GENERATORS: Record<SlashGenerator, { label: string; code: string }> = {
  "random-parts": {
    label: "Before: random parts",
    code: "fc.array(fc.string(), { minLength: 3 }).map((parts) => parts.join(\"/\"))",
  },
  "valid-parts": {
    label: "After: valid parts",
    code: "fc.array(namePart, { minLength: 3 }).map((parts) => parts.join(\"/\"))",
  },
};

function withSlashes(generator: SlashGenerator): Arbitrary<string> {
  const part = generator === "valid-parts" ? namePart : string();
  return array(part, { minLength: 3 }).map((parts) => parts.join("/"));
}

export type PropertyId = "trimmed" | "slashes" | "invalid-part" | "idempotent" | "schema-parity";

export interface PropertyResult {
  id: PropertyId;
  name: string;
  passed: boolean;
  /** How many values the property was set to try. */
  configuredRuns: number;
  /** How many values it tried: all of them when it passed, up to the first failure when it failed. */
  numRuns: number;
  seed: number;
  /** Every failing value fast-check found: the first one, then each smaller one it kept. */
  shrinkSteps: string[];
  numShrinks: number;
}

interface PropertyDefinition {
  id: PropertyId;
  name: string;
  arbitrary: Arbitrary<string>;
  predicate: (value: string) => boolean;
}

function definitions(codeBreak: BreakId, slashGenerator: SlashGenerator): PropertyDefinition[] {
  return [
    {
      id: "trimmed",
      name: "Valid names are accepted and trimmed",
      arbitrary: padded,
      predicate: (value) => normalizeRepository(value, codeBreak) === value.trim(),
    },
    {
      id: "slashes",
      name: "More than one slash is refused",
      arbitrary: withSlashes(slashGenerator),
      predicate: (value) => isRefused(value, codeBreak),
    },
    {
      id: "invalid-part",
      name: "An empty part or an outside character is refused",
      arbitrary: invalidPart,
      predicate: (value) => isRefused(value, codeBreak),
    },
    {
      id: "idempotent",
      name: "Normalizing twice changes nothing",
      arbitrary: padded,
      predicate: (value) => {
        const once = normalizeRepository(value, codeBreak);
        return normalizeRepository(once, codeBreak) === once;
      },
    },
    {
      id: "schema-parity",
      name: "The schema accepts every value the core accepts",
      arbitrary: padded,
      predicate: (value) => {
        normalizeRepository(value, codeBreak);
        return schemaAccepts(value, codeBreak);
      },
    },
  ];
}

export interface RunOptions {
  codeBreak: BreakId;
  slashGenerator: SlashGenerator;
  /** Omit for a new random seed, the way fast-check runs by default. */
  seed?: number;
  numRuns?: number;
}

/** A new seed in the range fast-check uses, shared by every property in one run. */
function randomSeed(): number {
  return Math.floor(Math.random() * 0x7fffffff);
}

/**
 * Runs every property once against the model with the given break. All
 * properties in one run share a seed, so the seed the demo reports
 * reproduces the whole run.
 */
export function runProperties({
  codeBreak,
  slashGenerator,
  seed = randomSeed(),
  numRuns = 100,
}: RunOptions): PropertyResult[] {
  return definitions(codeBreak, slashGenerator).map((definition) => {
    const details = check(property(definition.arbitrary, definition.predicate), {
      numRuns,
      seed,
      verbose: VerbosityLevel.Verbose,
    });
    return {
      id: definition.id,
      name: definition.name,
      passed: !details.failed,
      configuredRuns: numRuns,
      numRuns: details.numRuns,
      seed: details.seed,
      shrinkSteps: details.failures.map(([value]) => value),
      numShrinks: details.numShrinks,
    };
  });
}

/**
 * Shows a generated value as a JavaScript string literal, with every
 * character outside printable ASCII escaped, so a no-break space or a byte
 * order mark is visible on the page.
 */
export function showValue(value: string): string {
  const escaped = [...value]
    .map((character) => {
      const code = character.codePointAt(0) ?? 0;
      if (character === "\\" || character === '"') {
        return `\\${character}`;
      }
      if (character === "\t") {
        return "\\t";
      }
      if (character === "\n") {
        return "\\n";
      }
      if (character === "\r") {
        return "\\r";
      }
      if (code < 0x20 || code > 0x7e) {
        return code > 0xffff ? `\\u{${code.toString(16)}}` : `\\u${code.toString(16).padStart(4, "0")}`;
      }
      return character;
    })
    .join("");
  return `"${escaped}"`;
}
