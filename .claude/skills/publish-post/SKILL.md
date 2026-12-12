---
name: publish-post
description: Publish a finished blog post draft from src/content/drafts to the live schalkneethling.com site. Use when the author asks to publish, ship, release, or make live a draft post, or to prepare a draft for publishing.
---

# Publish a post

Read [docs/publishing-posts.md](../../../docs/publishing-posts.md) in full and
follow it exactly. It is the single source of truth for this procedure; this
skill only summarizes it.

The procedure, in order:

1. Identify the draft slug the author named in `src/content/drafts/`. Ask if
   it is ambiguous.
2. Have a separate Opus agent at medium effort review the draft, and report
   its findings to the author. If there are any, stop. Content changes need
   the author's approval, and the post moves only after the author has
   answered every finding and says publish. If the author asked only to
   prepare the draft, stop after the review even when it finds nothing.
3. Start a `post-<slug>` branch from an up-to-date `main`, unless the
   environment assigns a branch.
4. Run `pnpm post:publish <slug>` and show the dry-run output.
5. Run `pnpm post:publish <slug> --write`.
6. Stage the drafts and posts directories and confirm with
   `git diff --cached -M` that the change is a rename with only `pubDate`
   changed.
7. Run `pnpm post:verify <slug>`. If it cannot run, say so; do not claim the
   post is verified.
8. Commit as `post: <title>`, push, and open a pull request.
9. Merge once every pull request check has passed and every review thread is
   resolved. The author does not need to approve the merge separately. If a
   pull request review asks for a content change, do not move the post back
   to the drafts directory; report it to the author and stop.
10. After merging, switch to `main`, run `git pull && git trim`, and run
    `vp i` (or `pnpm install` without `vp`). Then run
    `pnpm post:await-deploy <merge-commit> <slug>` in the background and
    report its result. If it cannot reach the site, say so,
    do not call the post live, and give the author the command to run.

Never edit the post's content while publishing, never bypass a failing check,
and stop at the first failure with a clear report.
