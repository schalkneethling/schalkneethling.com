/**
 * A visualizer for opengraph-cards-maker: the title next to a cup of coffee,
 * with a symbol for the topic of the post drawn in the milk.
 */
import type { Visualizer, VisualizerContext } from "@schalkneethling/opengraph-cards-maker";

import { createCardDocument } from "./document.ts";
import { fitTitle } from "./fit-title.ts";
import { paintCup } from "./paint-cup.ts";
import { describeCard, symbols, visualSchema } from "./symbols.ts";
import type { SymbolName } from "./symbols.ts";

type Browser = Awaited<ReturnType<VisualizerContext["browser"]>>;
export type Page = Awaited<ReturnType<Browser["newPage"]>>;

const cardSize = { width: 1200, height: 630 };

function getSymbol({ id, visual }: VisualizerContext["card"]): SymbolName {
  const result = visualSchema.safeParse(visual);

  if (!result.success) {
    throw new Error(
      `Card "${id}" has an unknown symbol in its visual field. Use one of: ${Object.keys(symbols).join(", ")}.`,
      { cause: result.error },
    );
  }

  return result.data.symbol;
}

function getText({ id, title, cardText, eyebrow, siteName }: VisualizerContext["card"]) {
  const cardTitle = String(cardText || (title ?? "")).trim();

  if (!cardTitle) {
    throw new Error(`Card "${id}" needs a title.`);
  }

  return { title: cardTitle, siteName: String(eyebrow ?? siteName ?? "").trim() };
}

export default function latteArt(): Visualizer {
  // Painting a cup takes about a second, so each symbol is painted once and shared by its cards.
  const cups = new Map<SymbolName, string>();

  async function getCup(page: Page, name: SymbolName) {
    const painted = cups.get(name);

    if (painted) {
      return painted;
    }

    const { pours, seed, thickness } = symbols[name];
    const cup = await page.evaluate(paintCup, { pours, seed, thickness });
    cups.set(name, cup);

    return cup;
  }

  return {
    name: "latte-art",
    async render({ card, size, browser }) {
      const text = getText(card);
      const symbol = getSymbol(card);

      if (size.width !== cardSize.width || size.height !== cardSize.height) {
        throw new Error(
          `Latte art cards are ${cardSize.width} by ${cardSize.height}, not ${size.width} by ${size.height}.`,
        );
      }

      const instance = await browser();
      const page = await instance.newPage({ viewport: cardSize });

      try {
        const titleSize = await fitTitle(page, text);

        if (titleSize === null) {
          throw new Error(
            `The title of card "${card.id}" is too long for its card. Set a shorter ogCardText in the frontmatter.`,
          );
        }

        const cup = await getCup(page, symbol);

        return {
          alt: describeCard(text.title, symbol),
          html: createCardDocument({ ...text, titleSize, cup }),
        };
      } finally {
        await page.close();
      }
    },
  };
}
