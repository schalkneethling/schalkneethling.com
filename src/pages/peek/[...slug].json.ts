import type { APIRoute, GetStaticPaths } from "astro";
import { render, type CollectionEntry } from "astro:content";

import { getPublishedPosts } from "../../lib/posts";

/**
 * Serves one post's link previews as JSON, at `/peek/<post>.json`. The preview
 * card on the post page fetches it the first time the reader shows interest in
 * a link. The previews are collected by the Peek plugin while the post renders.
 */
export const getStaticPaths = (async () => {
  const posts = await getPublishedPosts();

  return posts.map((post) => ({ params: { slug: post.id }, props: { post } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute<{ post: CollectionEntry<"posts"> }> = async ({ props }) => {
  const { remarkPluginFrontmatter } = await render(props.post);

  return Response.json(remarkPluginFrontmatter.peek ?? {});
};
