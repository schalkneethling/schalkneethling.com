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
| `--dry-run` | Checks the links and prints the report without writing anything. |
| `--only-new` | Checks only links that have no cache entry yet. |
| `--limit N` | Checks at most N links. |
| `--refresh-images` | Downloads every preview image again, not only the missing ones. |
| `--report FILE` | Also writes the Markdown report to `FILE`. |

The refresh is not part of the build. It requests every external link in
`src/content/posts`, so a full run takes a few minutes.

`refreshedAt` in `links.json` is the time of the last refresh that changed an
entry. A refresh that changes nothing does not rewrite the file.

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

## Preview images

When a page names a preview image, the refresh downloads it, resizes it to 640
pixels wide, and stores it as an AVIF file in `public/peek-images/`. The entry
records the file as `image`, next to `imageUrl`, the address the page gave.

- The file is named after a hash of the downloaded bytes, so links whose pages
  share one picture share one file. All MDN pages do.
- An image is fetched once per link. A link that has one keeps it, even when
  its page later names a different address, because some sites (GitHub among
  them) change that address whenever the picture is redrawn. Use
  `--refresh-images` to replace them.
- A download that fails is tried again on the next run.
- A stored file that no entry uses any more is deleted.

Readers never load a picture from the other site: the card only shows the
copies in `public/peek-images/`.

The titles and descriptions come from third parties. Render them as text, never
as HTML.
