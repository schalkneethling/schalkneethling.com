import { z } from "astro/zod";

/**
 * How the width of a pour changes from its start to its end. The painter holds
 * the curve behind each name.
 */
export type PourShape =
  | "bar"
  | "bead"
  | "drop"
  | "even"
  | "leaf"
  | "lobe"
  | "ribbon"
  | "side"
  | "tick"
  | "tooth"
  | "torso";

/** One pour of milk: an SVG path, its widest radius in CSS pixels, and its shape. */
export interface Pour {
  path: string;
  radius: number;
  shape: PourShape;
}

export interface CoffeeSymbol {
  /** Completes the sentence "a cup of coffee with ... drawn in the milk". */
  description: string;
  /** Picks the swirls and bubbles. Another number gives another cup of the same symbol. */
  seed: number;
  /** Multiplies the radius of every pour. */
  thickness: number;
  pours: Pour[];
}

const defaultThickness = 1.24;

function pour(path: string, radius: number, shape: PourShape): Pour {
  return { path, radius, shape };
}

function getGearTeeth() {
  const toothCount = 8;

  return Array.from({ length: toothCount }, (_, index) => {
    const angle = (index * Math.PI * 2) / toothCount;
    const x = Math.cos(angle);
    const y = Math.sin(angle);

    return pour(`M${x * 62},${y * 62} L${x * 92},${y * 92}`, 15, "tooth");
  });
}

function getFernLeaves() {
  const pairs = [
    { reach: 62, rise: 44, radius: 12.5 },
    { reach: 82, rise: 46, radius: 13 },
    { reach: 84, rise: 40, radius: 12.5 },
    { reach: 66, rise: 30, radius: 11 },
  ];

  return pairs.flatMap(({ reach, rise, radius }, index) => {
    const y = -30 + index * 34;

    return [-1, 1].map((side) =>
      pour(
        `M${side * reach},${y - rise + 14} Q${side * reach * 0.72},${y + 8} ${side * 3},${y + 34}`,
        radius,
        "drop",
      ),
    );
  });
}

// Paths are drawn around the center of the cup, which is at 0,0.
export const symbols = {
  css: {
    description: "a pair of curly braces",
    seed: 37435,
    thickness: 1.12,
    pours: [
      pour("M-24,-100 C-88,-104 -46,-18 -108,0 C-46,18 -88,104 -24,100", 17, "ribbon"),
      pour("M24,-100 C88,-104 46,-18 108,0 C46,18 88,104 24,100", 17, "ribbon"),
    ],
  },
  html: {
    description: "an HTML closing tag",
    seed: 55121,
    thickness: defaultThickness,
    pours: [
      pour("M-52,-62 Q-92,-14 -112,0 Q-92,14 -52,62", 15, "leaf"),
      pour("M52,-62 Q92,-14 112,0 Q92,14 52,62", 15, "leaf"),
      pour("M26,-88 Q2,0 -26,88", 15, "leaf"),
    ],
  },
  javascript: {
    description: "a JavaScript function arrow",
    seed: 97533,
    thickness: defaultThickness,
    pours: [
      pour("M-112,-24 Q-66,-32 -14,-24", 14, "leaf"),
      pour("M-112,26 Q-66,34 -14,26", 14, "leaf"),
      pour("M18,-78 Q74,-16 104,0 Q74,16 18,78", 18, "leaf"),
    ],
  },
  typescript: {
    description: "the letter T between angle brackets",
    seed: 63287,
    thickness: defaultThickness,
    pours: [
      pour("M-70,-60 Q-104,-14 -122,0 Q-104,14 -70,60", 13, "leaf"),
      pour("M70,-60 Q104,-14 122,0 Q104,14 70,60", 13, "leaf"),
      pour("M-46,-52 Q0,-56 46,-52", 10.5, "bar"),
      pour("M0,-46 Q2,10 0,68", 12.5, "torso"),
    ],
  },
  testing: {
    description: "a check mark",
    seed: 7463,
    thickness: defaultThickness,
    pours: [pour("M-96,-14 Q-58,22 -34,70 Q14,-34 104,-84", 22, "tick")],
  },
  nodejs: {
    description: "a hexagon",
    seed: 96916,
    thickness: defaultThickness,
    pours: [
      pour("M0,-102 L88,-51", 17, "side"),
      pour("M88,-51 L88,51", 17, "side"),
      pour("M88,51 L0,102", 17, "side"),
      pour("M0,102 L-88,51", 17, "side"),
      pour("M-88,51 L-88,-51", 17, "side"),
      pour("M-88,-51 L0,-102", 17, "side"),
    ],
  },
  git: {
    description: "a Git branch",
    seed: 23384,
    thickness: 1.12,
    pours: [
      pour("M-44,-74 L-44,74", 11, "even"),
      pour("M-44,44 C-40,0 46,22 54,-44", 11, "even"),
      pour("M-44,-80 l0,.1", 21, "bead"),
      pour("M-44,80 l0,.1", 21, "bead"),
      pour("M56,-54 l0,.1", 21, "bead"),
    ],
  },
  accessibility: {
    description: "a person with outstretched arms",
    seed: 19370,
    thickness: defaultThickness,
    pours: [
      pour("M0,-90 l0,.1", 20, "bead"),
      pour("M-104,-44 Q0,-14 104,-44", 14.5, "leaf"),
      pour("M0,-32 Q0,0 0,30", 18, "torso"),
      pour("M-5,6 Q-12,56 -44,108", 16, "drop"),
      pour("M5,6 Q12,56 44,108", 16, "drop"),
    ],
  },
  ai: {
    description: "a terminal prompt",
    seed: 78822,
    thickness: defaultThickness,
    pours: [
      pour("M-96,-76 Q-36,-14 -8,0 Q-36,14 -96,76", 19, "leaf"),
      pour("M10,76 Q54,84 104,76", 14, "leaf"),
    ],
  },
  tooling: {
    description: "a gear",
    seed: 17095,
    thickness: 1.05,
    pours: [
      pour("M-49,0 A49,49 0 1 0 49,0 A49,49 0 1 0 -49,0", 19, "even"),
      ...getGearTeeth(),
    ],
  },
  heart: {
    description: "a heart",
    seed: 68844,
    thickness: 1.06,
    pours: [
      pour("M-43,-36 C-48,4 -16,54 0,102", 50, "lobe"),
      pour("M43,-36 C48,4 16,54 0,102", 50, "lobe"),
    ],
  },
  fern: {
    description: "a fern",
    seed: 55195,
    thickness: 1.08,
    pours: [
      pour("M0,112 Q0,20 0,-44", 4.5, "even"),
      pour("M-17,-86 Q-22,-62 0,-34", 18, "drop"),
      pour("M17,-86 Q22,-62 0,-34", 18, "drop"),
      ...getFernLeaves(),
    ],
  },
} satisfies Record<string, CoffeeSymbol>;

export type SymbolName = keyof typeof symbols;

export const symbolNames = Object.keys(symbols) as SymbolName[];

const fallbackSymbol: SymbolName = "fern";

const symbolByTag = new Map<string, SymbolName>([
  ["css", "css"],
  ["html", "html"],
  ["javascript", "javascript"],
  ["jsdoc", "javascript"],
  ["vuejs", "javascript"],
  ["zod", "javascript"],
  ["typescript", "typescript"],
  ["testing", "testing"],
  ["playwright", "testing"],
  ["visual-regression-testing", "testing"],
  ["nodejs", "nodejs"],
  ["git", "git"],
  ["github", "git"],
  ["accessibility", "accessibility"],
  ["ai", "ai"],
  ["codingwithai", "ai"],
  ["agentic-engineering", "ai"],
  ["autoresearch", "ai"],
  ["tooling", "tooling"],
  ["tools", "tooling"],
  ["devtools", "tooling"],
  ["developer-tools", "tooling"],
  ["automation", "tooling"],
  ["workflows", "tooling"],
  ["ramblings", "heart"],
  ["mental-health", "heart"],
]);

/** The `visual` field of a card. A card without one gets the fern. */
export const visualSchema = z
  .object({ symbol: z.enum(symbolNames).default(fallbackSymbol) })
  .default({ symbol: fallbackSymbol });

const tagsSchema = z.array(z.string()).catch([]);

/** Finds the symbol of the first tag that has one. Takes the raw `tags` from frontmatter. */
export function getSymbolForTags(tags: unknown): SymbolName {
  for (const tag of tagsSchema.parse(tags)) {
    const symbol = symbolByTag.get(tag.toLowerCase());

    if (symbol) {
      return symbol;
    }
  }

  return fallbackSymbol;
}

/** Alternative text for the finished card, for `og:image:alt`. */
export function describeCard(title: string, symbol: SymbolName) {
  return `“${title}” next to a cup of coffee with ${symbols[symbol].description} drawn in the milk.`;
}

interface PostFrontmatter {
  title: string;
  ogCardText?: string;
  tags: string[];
}

/** Describes the card of a post, which shows `ogCardText` in place of the title when it is set. */
export function describePostCard({ title, ogCardText, tags }: PostFrontmatter) {
  const cardText = ogCardText?.trim() || title;

  return describeCard(cardText, getSymbolForTags(tags));
}
