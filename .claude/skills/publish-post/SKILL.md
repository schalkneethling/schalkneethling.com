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
3. Ask the author two questions, even when the request already said
   publish: is every review round finished, and should this post also go to
   Standard.site? Continue only when the author says review is finished.
4. Start a `post-<slug>` branch from an up-to-date `main`, unless the
   environment assigns a branch.
5. If the draft has no `standardSite` decision, or the author's answer
   differs from it, set `standardSite.publish` to the answer and commit that
   change on its own. `pnpm post:publish` refuses a draft without a decision.
6. Run `pnpm post:publish <slug>` and show the dry-run output.
7. Run `pnpm post:publish <slug> --write`.
8. Stage the drafts and posts directories and confirm with
   `git diff --cached -M` that the change is a rename with only `pubDate`
   changed.
9. Run `pnpm post:verify <slug>`. If it cannot run, say so; do not claim the
   post is verified.
10. Commit as `post: <title>`, push, and open a pull request.
11. Merge once every pull request check has passed and every review thread
    is resolved. The author does not need to approve the merge separately.
    If a pull request review asks for a content change, do not move the post
    back to the drafts directory; report it to the author and stop.
12. After merging, switch to `main`, run `git pull && git trim`, and run
    `vp i` (or `pnpm install` without `vp`). Then run
    `pnpm post:await-deploy <merge-commit> <slug>` in the background and
    report its result. If it cannot reach the site, say so,
    do not call the post live, and give the author the command to run.
13. When the post has `standardSite.publish: true`, tell the author the
    Standard.site record comes next. Run the three commands in the publishing
    doc's "Recording the Standard.site record" section only when the author
    asks, and run the write only after the read-only sync succeeds; otherwise
    give the author all three. Merge the follow-up pull request only when
    every check has passed, every review thread is resolved, and it changes
    only the `documentAtUri` line.

Never edit the post's content while publishing, never bypass a failing check,
and stop at the first failure with a clear report.
