import { defineConfig } from "astro/config";

import mdx from "@astrojs/mdx";
import { satteri } from "@astrojs/markdown-satteri";

import { createPeekPlugin } from "./src/lib/peekPlugin.ts";

const SITE_URL = "https://schalkneethling.com/";

// https://astro.build/config
export default defineConfig({
  site: SITE_URL,
  markdown: {
    processor: satteri({
      hastPlugins: [
        createPeekPlugin({
          siteUrl: SITE_URL,
          postsDirectory: "src/content/posts",
          cachePath: "src/data/peek-cache/links.json",
        }),
      ],
    }),
    syntaxHighlight: {
      type: "shiki",
      excludeLangs: ["math", "mermaid"],
    },
    shikiConfig: { theme: "dracula" },
  },
  redirects: {
    "/now": {
      status: 301,
      destination: "/about",
    },
  },
  integrations: [mdx()],
});
