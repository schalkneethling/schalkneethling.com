---
title: "Five Things I Learned Writing Playwright ARIA Snapshots"
pubDate: 2026-12-20
description: "toMatchAriaSnapshot() checks roles, names, order, content, and counts in one readable assertion. This post covers the mistakes I made writing snapshots for a usermedia demo. Tested with Playwright 1.63."
author: "Schalk Neethling"
tags: ["testing", "accessibility"]
standardSite:
  publish: true
  documentAtUri: at://did:plc:brimpw7k46xczmr4pqst45df/site.standard.document/3n54obeety22f
---

If you write Playwright tests, there is a good chance you check a page with a handful of separate assertions: one for a heading, one for a button's state, one for the number of list items. Playwright has had another option since version 1.49, [`toMatchAriaSnapshot()`](https://playwright.dev/docs/aria-snapshots), and I do not think many people know about it. I like it because one readable assertion covers the accessibility tree, the order of elements, their text content, and sometimes the item count as well. I used it throughout a recent study of camera and microphone APIs, and I hit five things worth knowing. This post covers each one.

## What a Snapshot Looks Like

An ARIA snapshot is a YAML description of part of the accessibility tree: each line is a role, an optional accessible name in quotes, and optional states in square brackets. Here is the assertion that checks what a page looks like after someone presses "Stop camera":

```js
await expect(page.getByRole('main')).toMatchAriaSnapshot(`
  - main:
    - button "Hide preview" [disabled]
    - button "Stop camera" [disabled]
    - status: ${JSON.stringify(messages.stopped)}
    - region "Tracks":
      - list "Tracks":
        - listitem: ${endedTrack}
        - listitem: ${endedTrack}
`);
```

In a few lines, that checks that both buttons are disabled, that the status message says the camera stopped, that the tracks list sits in a region named "Tracks", and that it holds items describing ended tracks. The messages come from an importable constants module, so the test does not hard-code the wording.

## 1. Entries Listed Together Must Be Siblings in the Tree

Matching is partial by default: the [Playwright documentation](https://playwright.dev/docs/aria-snapshots#partial-matching) explains that you can omit names, states, and entire children, and the template still matches. You can also start the template at any depth. A template that holds only `- list "Tracks":` and its items matches, even though the list sits two levels below `main`.

What you cannot do is list two entries side by side when the tree does not have them side by side. Claude's first version of the snapshot above put the list directly under the buttons and left out the region. In the tree, the list is a child of the region, so the button and the list are not siblings, and the snapshot failed. Leaving out the outer `- main:` line is fine; leaving out a level between entries you list together is not.

## 2. A Colon Followed by a Space Breaks the YAML

Track labels differ between engines, so the list items use a regular expression. Claude's first pattern looked like this:

```yaml
- listitem: /^video, ".*": live$/
```

Playwright refused to parse it: "Nested mappings are not allowed in compact mappings." The template is YAML, and in YAML a colon followed by a space starts a key-value pair, even inside what looks like a regular expression. Replacing the space with `\s` keeps the pattern effectively the same and the YAML valid:

```js
// \s stands in for the space after the colon, which YAML would read as a mapping.
const endedTrack = String.raw`/^(audio|video), ".*":\sended, enabled, not muted$/`;
```

`String.raw` keeps the backslash in the template literal, so the regular expression arrives intact.

## 3. Regular Expressions Handle What Engines Do Differently

That same pattern does a second job. `getTracks()` does not promise an order, so the audio track may come first in one engine and the video track first in another. `(audio|video)` accepts either, so both items can use the same pattern. That pattern does not pin the count, though: matching is partial by default, so a list with a third matching item would still pass. To require exactly two, add `- /children: equal` under the list, as section 4 shows. Even then, two audio tracks or two video tracks would also pass, so the snapshot checks for two tracks of either kind, not one of each. The [regular expression section](https://playwright.dev/docs/aria-snapshots#matching-with-regular-expressions) of the documentation shows the same idea for a heading with a changing number.

## 4. An Empty List Needs `/children: equal`

After a failed request, the page should clear the tracks list. By default, Playwright applies partial matching to a snapshot. A template that contains the list but none of its items therefore matches that list whether it has items or not, so it cannot show that the list is empty. Claude first told me that an empty list could not be asserted with a snapshot at all and used `toHaveCount(0)` instead. That was wrong. Playwright 1.52 added a [`/children` property](https://playwright.dev/docs/aria-snapshots#strict-matching), and with `equal`, a node with no listed children must have none:

```yaml
- list "Tracks":
  - /children: equal
```

I checked this against Playwright 1.63: the template passes for an empty list and fails as soon as the list has an item.

## 5. Playwright Computes Roles Itself

The new `<usermedia>` HTML element shipped in Chrome 151, and Chrome exposes it to assistive technology as a button named "Use microphone and camera". Yet `page.getByRole('button', { name: 'Use microphone and camera' })` found nothing, and the snapshot showed the element as `generic` with no name.

The reason is that Playwright does not read the browser's accessibility tree. It computes roles and names from the DOM, with its own [table of implicit roles by tag name](https://github.com/microsoft/playwright/blob/main/packages/injected/src/roleUtils.ts). An element that table does not know gets no role. Claude confirmed the difference by checking Chrome's accessibility tree, which listed the element as a button with that name. So for a brand-new element, a snapshot can only tell you what Playwright thinks, not what a screen reader user hears. The tests for that project locate the element by its tag, with a comment that says why.

## Wrapping Up

If you take one thing from this post, I would make it this: an ARIA snapshot is a compact way to check structure, names, states, order, and content together. Remember, the templates use YAML, so mind the syntax. Also, Playwright—not the browser—decides the roles. One more habit from this work: after writing a snapshot, change one expected value and run it once to see it fail. A snapshot that cannot fail is not testing anything.

**How this work was done:** I build and write in collaboration with AI, mostly Claude Code. So the work described and the post itself were made through this collaboration. I hope you find both the work and the words meaningful, or at least useful. Thank you.

## Further Reading

- [Playwright: ARIA snapshots](https://playwright.dev/docs/aria-snapshots): the full syntax, partial and strict matching, and how to generate snapshots.
- [Playwright release notes, version 1.52](https://playwright.dev/docs/release-notes#version-152): when `/children` and `/url` were added.
- [Playwright roleUtils.ts](https://github.com/microsoft/playwright/blob/main/packages/injected/src/roleUtils.ts): where Playwright maps tag names to implicit roles.
