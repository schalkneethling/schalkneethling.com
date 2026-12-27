import path from "node:path";
import {
  createCardsFromContentFiles,
  generateOpenGraphCards,
} from "@schalkneethling/opengraph-cards-maker";

import latteArt from "./latte-art/index.ts";
import { getSymbolForTags } from "./latte-art/symbols.ts";

const cards = await createCardsFromContentFiles({
  contentDir: "src/content/posts",
  extensions: [".md", ".mdx"],
  eyebrow: "Scripting on Caffeine",
  mapCard: (card, { frontmatter }) => ({
    ...card,
    visual: { symbol: getSymbolForTags(frontmatter.tags) },
  }),
});

await generateOpenGraphCards({
  outputDir: path.resolve("public/og/posts"),
  cleanOutputDir: true,
  visualizer: latteArt(),
  cards,
});

console.log(`Generated ${cards.length} post Open Graph card(s).`);
