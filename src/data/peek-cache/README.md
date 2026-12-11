# Peek cache

`links.json` holds the preview metadata for the external pages that posts link
to: a title, a description, a site name, and the address of a preview image.
Peek, the link preview card on post pages, reads it at build time.

Refresh the cache with:

```sh
pnpm refresh:peek
```

| Option | Effect |
|---|---|
| `--dry-run` | Checks the links and prints the report without writing the cache. |
| `--only-new` | Checks only links that have no cache entry yet. |
| `--limit N` | Checks at most N links. |
| `--report FILE` | Also writes the Markdown report to `FILE`. |

The refresh is not part of the build. It requests every external link in
`src/content/posts`, so a full run takes a few minutes.

## What a refresh does to an entry

Each link gets one of four results, stored as the entry's `status`:

| Status | Meaning | Effect on the entry |
|---|---|---|
| `ok` | The page loaded. | Replaced with the fresh metadata. |
| `dead` | HTTP 404 or 410, or the host name no longer resolves. | Replaced, which removes the preview. The link is listed in the report. |
| `blocked` | The server answered but refused or failed, for example HTTP 403. | A previous `ok` entry is kept. |
| `unreachable` | No response arrived, for example a timeout. | A previous `ok` entry is kept. |

The report lists each link that kept a previous `ok` entry this way. A link
that is listed there month after month is probably broken.

The entry of a link that no post contains any more is removed.

The titles and descriptions come from third parties. Render them as text, never
as HTML.
