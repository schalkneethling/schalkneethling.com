import path from "node:path";
import {
  createCardsFromContentFiles,
  generateOpenGraphCards,
} from "@schalkneethling/opengraph-cards-maker";

const outputDir = path.resolve("public/og/posts");
const background = path.resolve("src/assets/open-graph/post-card-template-2026.webp");

const cards = await createCardsFromContentFiles({
  contentDir: "src/content/posts",
  extensions: [".md", ".mdx"],
  eyebrow: "Scripting on Caffeine",
  mapCard: (card) => ({
    ...card,
    background: {
      src: background,
    },
    theme: {
      // The default template uses the accent only for the bar along the top
      // edge and the status label. Post cards have no status, so a transparent
      // accent removes the bar, which would otherwise cover the lights.
      accent: "transparent",
      foreground: "#F7FBFE",
      muted: "#EAF7FC",
    },
  }),
});

await generateOpenGraphCards({
  outputDir,
  cleanOutputDir: true,
  cards,
});

console.log(`Generated ${cards.length} post Open Graph card(s).`);
