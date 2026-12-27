import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

let fontFaces: string | undefined;

function readPackageFile(file: string, encoding: "utf8" | "base64") {
  const url = import.meta.resolve(`@fontsource/barlow-condensed/${file}`);

  return readFileSync(fileURLToPath(url), encoding);
}

/**
 * Barlow Condensed as a style sheet with the font files inside it, so that a
 * build needs no request to a font service and looks the same on every machine.
 */
export function getFontFaces() {
  fontFaces ??= readPackageFile("600.css", "utf8").replace(/src:[^;]*;/g, (source) => {
    const file = source.match(/files\/[^)]+\.woff2/)?.[0];

    if (!file) {
      throw new Error(`Barlow Condensed has no WOFF2 file in: ${source}`);
    }

    return `src: url(data:font/woff2;base64,${readPackageFile(file, "base64")}) format("woff2");`;
  });

  return fontFaces;
}
