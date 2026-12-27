import { escapeHTML } from "@schalkneethling/opengraph-cards-maker";

import { getFontFaces } from "./font.ts";

export interface CardText {
  title: string;
  siteName: string;
}

interface CardDocument extends CardText {
  /** In CSS pixels. */
  titleSize: number;
  /** The cup as a data URL. The title is measured without it. */
  cup?: string;
}

const longestUnbrokenWord = 16;

/** Keeps short names such as contrast-color() on one line. */
function getTitleHTML(title: string) {
  return title
    .split(" ")
    .map((word) => {
      const keepTogether = word.includes("-") && word.length <= longestUnbrokenWord;

      return keepTogether ? `<span class="unbroken">${escapeHTML(word)}</span>` : escapeHTML(word);
    })
    .join(" ");
}

// The card is always 1200 by 630, so every measurement is in fixed pixels. The
// center of the cup is at 962,315. The painter and the title fitter rely on it.
const styles = `
@property --card-color-night { syntax: "<color>"; inherits: true; initial-value: #012a4a; }
@property --card-color-dusk { syntax: "<color>"; inherits: true; initial-value: #013a63; }
@property --card-color-glow { syntax: "<color>"; inherits: true; initial-value: #024a78; }
@property --card-color-title { syntax: "<color>"; inherits: true; initial-value: #e6f4fa; }
@property --card-color-site-name { syntax: "<color>"; inherits: true; initial-value: #89c2d9; }
@property --card-title-size { syntax: "<length>"; inherits: true; initial-value: 40px; }

body {
  position: relative;
  width: 1200px;
  height: 630px;
  margin: 0;
  overflow: hidden;
  background: radial-gradient(
    circle 700px at 962px 315px,
    var(--card-color-glow) 0%,
    var(--card-color-dusk) 55%,
    var(--card-color-night) 100%
  );
  color: var(--card-color-title);
  font-family: "Barlow Condensed", "Arial Narrow", sans-serif;
  font-weight: 600;
}

.cup {
  position: absolute;
  top: -15px;
  left: 632px;
  width: 660px;
  height: 660px;
}

.title-area {
  position: absolute;
  top: 48px;
  left: 56px;
  width: 1144px;
  height: 534px;
}

/* An empty float with the outline of the saucer. The title wraps around it. */
.title-area::before {
  float: right;
  width: 556px;
  height: 534px;
  content: "";
  shape-margin: 28px;
  shape-outside: circle(284px at 318px 267px);
}

h1 {
  margin: 0;
  font-size: var(--card-title-size);
  font-weight: inherit;
  letter-spacing: -0.005em;
  line-height: 0.98;
  text-wrap: pretty;
}

.unbroken {
  white-space: nowrap;
}

.site-name {
  position: absolute;
  bottom: 48px;
  left: 56px;
  margin: 0;
  color: var(--card-color-site-name);
  font-size: 36px;
  line-height: 1.1;
}
`;

export function createCardDocument({ title, siteName, titleSize, cup }: CardDocument) {
  return `<!doctype html>
<html lang="en" style="--card-title-size: ${titleSize}px">
<head>
<meta charset="utf-8">
<title>${escapeHTML(title)}</title>
<style>
${getFontFaces()}
${styles}
</style>
</head>
<body>
${cup ? `<img class="cup" src="${cup}" alt="">` : ""}
<div class="title-area"><h1>${getTitleHTML(title)}</h1></div>
${siteName ? `<p class="site-name">${escapeHTML(siteName)}</p>` : ""}
</body>
</html>`;
}
