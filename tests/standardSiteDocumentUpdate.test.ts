import { mkdtempDisposable } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Client } from "@atproto/lex";
import { describe, expect, it, vi } from "vitest";

import {
  parseSyncOptions,
  replaceStandardSiteDocument,
} from "../scripts/sync-standard-site-records";
import type { StandardSiteRemoteRecord } from "../src/lib/standardSiteInspection";
import type { StandardSiteDocumentPayload } from "../src/lib/standardSitePayloads";
import {
  previewStandardSiteDocumentUpdate,
  selectStandardSiteDocumentUpdates,
  syncStandardSiteDocumentUpdates,
  updateStandardSiteDocuments,
} from "../src/lib/standardSiteDocumentUpdate";
import { reserveStandardSiteCreate } from "../src/lib/standardSiteRecovery";

const publisherDid = "did:plc:brimpw7k46xczmr4pqst45df";
const publicationAtUri = `at://${publisherDid}/site.standard.publication/3mrd3atn7qc2y`;
const rkey = "3n5m5t3jykk2v";
const atUri = `at://${publisherDid}/site.standard.document/${rkey}`;
const currentCid =
  "bafyreiapvnarfn3nl2wvg27hsylli5zqvou7a74p7od5mu4detprtejapy";
const newCid = "bafyreihdnm3v25uaptt5vjvnpfsfgb6fbhxew2ye3l6q4ndm7xi5wpc4vy";

const payload = {
  $type: "site.standard.document",
  site: publicationAtUri,
  path: "/posts/example/",
  title: "Example post",
  description: "An example post.",
  publishedAt: "2026-07-23T00:00:00.000Z",
  tags: ["atproto"],
  textContent: "First line\nNew line",
} as const satisfies StandardSiteDocumentPayload;

const oldValue = { ...payload, textContent: "First line\nOld line" };
const update = { id: "example", atUri, payload };

function createServices(value: unknown = oldValue) {
  return {
    getRecord: vi.fn(
      async (): Promise<StandardSiteRemoteRecord | undefined> => ({
        uri: atUri,
        cid: currentCid,
        value,
      }),
    ),
    putRecord: vi.fn(async () => ({ uri: atUri, cid: newCid })),
  };
}

describe("Standard.site document update preview", () => {
  it("reports the changed fields and lines of text", async () => {
    const { getRecord } = createServices();

    await expect(
      previewStandardSiteDocumentUpdate(update, publisherDid, getRecord),
    ).resolves.toEqual({
      source: "example",
      atUri,
      collection: "site.standard.document",
      status: "found",
      cid: currentCid,
      changes: [
        { field: "textContent", removed: ["Old line"], added: ["New line"] },
      ],
    });
  });

  it("reports no changes for a current record", async () => {
    const { getRecord } = createServices({ ...payload });

    await expect(
      previewStandardSiteDocumentUpdate(update, publisherDid, getRecord),
    ).resolves.toMatchObject({ status: "found", changes: [] });
  });

  it("reports both values of a short field, and a path of another post", async () => {
    const { getRecord } = createServices({
      ...payload,
      path: "/posts/other/",
    });

    await expect(
      previewStandardSiteDocumentUpdate(update, publisherDid, getRecord),
    ).resolves.toMatchObject({
      status: "path mismatch",
      changes: [
        { field: "path", before: "/posts/other/", after: "/posts/example/" },
      ],
    });
  });

  it.each([
    [
      "a repeated line",
      "First line\nNew line\nNew line",
      { removed: ["New line"], added: [] },
    ],
    [
      "reordered lines",
      "New line\nFirst line",
      { removed: [], added: [], isReordered: true },
    ],
  ])("reports %s", async (_name, textContent, change) => {
    const { getRecord } = createServices({ ...payload, textContent });

    await expect(
      previewStandardSiteDocumentUpdate(update, publisherDid, getRecord),
    ).resolves.toMatchObject({
      changes: [{ field: "textContent", ...change }],
    });
  });

  it("reports a missing record", async () => {
    await expect(
      previewStandardSiteDocumentUpdate(
        update,
        publisherDid,
        async () => undefined,
      ),
    ).resolves.toMatchObject({ status: "missing" });
  });
});

describe("Standard.site document updates", () => {
  it("replaces the managed fields, keeps the others, and swaps on the current CID", async () => {
    const bskyPostRef = {
      uri: `at://${publisherDid}/app.bsky.feed.post/3n5m5t3jykk2w`,
      cid: currentCid,
    };
    const services = createServices({ ...oldValue, bskyPostRef });

    await expect(
      updateStandardSiteDocuments([update], publisherDid, services),
    ).resolves.toEqual([
      {
        action: "update",
        id: "example",
        uri: atUri,
        previousCid: currentCid,
        cid: newCid,
        changedFields: ["textContent"],
      },
    ]);
    expect(services.putRecord).toHaveBeenCalledExactlyOnceWith(
      { ...payload, bskyPostRef },
      rkey,
      currentCid,
    );
  });

  it("removes text that the post no longer has", async () => {
    const services = createServices();
    const { textContent: _textContent, ...payloadWithoutText } = payload;

    await updateStandardSiteDocuments(
      [{ ...update, payload: payloadWithoutText }],
      publisherDid,
      services,
    );

    expect(services.putRecord).toHaveBeenCalledExactlyOnceWith(
      payloadWithoutText,
      rkey,
      currentCid,
    );
  });

  it("does not write a record that is current", async () => {
    const services = createServices({ ...payload });

    await expect(
      updateStandardSiteDocuments([update], publisherDid, services),
    ).resolves.toEqual([
      { action: "unchanged", id: "example", uri: atUri, cid: currentCid },
    ]);
    expect(services.putRecord).not.toHaveBeenCalled();
  });

  it("writes nothing when one of the records belongs to another post", async () => {
    const services = createServices();
    const mismatched = {
      ...update,
      id: "other",
      payload: { ...payload, path: "/posts/other/" },
    };

    await expect(
      updateStandardSiteDocuments([update, mismatched], publisherDid, services),
    ).rejects.toThrow(
      "other AT-URI identifies the record for /posts/example/, expected /posts/other/",
    );
    expect(services.putRecord).not.toHaveBeenCalled();
  });

  it("fails when the record is missing", async () => {
    const services = createServices();
    services.getRecord.mockResolvedValue(undefined);

    await expect(
      updateStandardSiteDocuments([update], publisherDid, services),
    ).rejects.toThrow("example has no remote record to update");
    expect(services.putRecord).not.toHaveBeenCalled();
  });

  it("fails when the write returns another record", async () => {
    const services = createServices();
    services.putRecord.mockResolvedValue({ uri: `${atUri}x`, cid: newCid });

    await expect(
      updateStandardSiteDocuments([update], publisherDid, services),
    ).rejects.toThrow(`expected URI ${atUri} and a CID`);
  });

  it("attaches completed updates when a later one fails", async () => {
    const services = createServices();
    services.putRecord
      .mockResolvedValueOnce({ uri: atUri, cid: newCid })
      .mockRejectedValueOnce(new Error("Record was at another CID"));

    await expect(
      updateStandardSiteDocuments([update, update], publisherDid, services),
    ).rejects.toMatchObject({
      message: "Record was at another CID",
      completedResults: [{ action: "update", id: "example" }],
    });
  });
});

describe("Standard.site document update command", () => {
  const otherAtUri = `at://${publisherDid}/site.standard.document/3n5m5t3jykk2w`;
  const documents = [
    { id: "example", action: "update", documentAtUri: atUri, payload },
    { id: "other", action: "update", documentAtUri: otherAtUri, payload },
  ];

  it("never writes in a dry run", async () => {
    const services = createServices();

    await expect(
      syncStandardSiteDocumentUpdates(
        documents,
        { write: false, updateIds: ["example"] },
        publisherDid,
        services,
      ),
    ).resolves.toEqual({
      inspections: [expect.objectContaining({ source: "example" })],
    });
    expect(services.putRecord).not.toHaveBeenCalled();
  });

  it("writes only the named posts", async () => {
    await using temporaryDirectory = await mkdtempDisposable(
      join(tmpdir(), "standard-site-update-"),
    );
    const services = createServices();

    await syncStandardSiteDocumentUpdates(
      documents,
      { write: true, updateIds: ["example"] },
      publisherDid,
      services,
      join(temporaryDirectory.path, "recovery.json"),
    );

    expect(services.putRecord).toHaveBeenCalledExactlyOnceWith(
      payload,
      rkey,
      currentCid,
    );
  });

  it("writes nothing while a create is pending", async () => {
    await using temporaryDirectory = await mkdtempDisposable(
      join(tmpdir(), "standard-site-update-"),
    );
    const journalPath = join(temporaryDirectory.path, "recovery.json");
    const services = createServices();

    await reserveStandardSiteCreate(
      {
        sourcePath: "src/content/posts/new-post.md",
        canonicalUrl: "https://schalkneethling.com/posts/new-post/",
        collection: "site.standard.document",
      },
      journalPath,
    );

    await expect(
      syncStandardSiteDocumentUpdates(
        documents,
        { write: true, updateIds: ["example"] },
        publisherDid,
        services,
        journalPath,
      ),
    ).rejects.toThrow("Pending creates must be reconciled before updates");
    expect(services.putRecord).not.toHaveBeenCalled();
  });
});

describe("Standard.site document update selection", () => {
  const documents = [
    { id: "example", action: "update", documentAtUri: atUri, payload },
    { id: "new-post", action: "create", payload },
    { id: "private", action: "skip", reason: "publishing disabled" },
  ];

  it("selects each named post once", () => {
    expect(
      selectStandardSiteDocumentUpdates(documents, ["example", "example"]),
    ).toEqual([update]);
  });

  it.each([
    ["unknown", "unknown is not a published post"],
    ["new-post", "new-post has no Standard.site record to update"],
    ["private", "private cannot be updated: publishing disabled"],
  ])("rejects %s", (id, message) => {
    expect(() => selectStandardSiteDocumentUpdates(documents, [id])).toThrow(
      message,
    );
  });
});

describe("Standard.site sync options", () => {
  it("is a dry run without arguments", () => {
    expect(parseSyncOptions([])).toEqual({ write: false, updateIds: [] });
  });

  it("accepts write mode and several posts to update", () => {
    expect(
      parseSyncOptions(["--update", "one", "--write", "--update", "two"]),
    ).toEqual({ write: true, updateIds: ["one", "two"] });
  });

  it.each([[["--wirte"]], [["example"]], [["--update"]], [["--update", ""]]])(
    "rejects %j",
    (args) => {
      expect(() => parseSyncOptions(args)).toThrow();
    },
  );
});

describe("Standard.site document replacement", () => {
  it("sends the current CID as swapRecord", async () => {
    let requestBody: unknown;
    const client = new Client(async (path, init) => {
      expect(path).toBe("/xrpc/com.atproto.repo.putRecord");
      requestBody = JSON.parse(await new Response(init.body).text());

      return Response.json({ uri: atUri, cid: newCid });
    });

    await expect(
      replaceStandardSiteDocument(
        client,
        publisherDid,
        payload,
        rkey,
        currentCid,
      ),
    ).resolves.toMatchObject({ uri: atUri, cid: newCid });
    expect(requestBody).toMatchObject({
      repo: publisherDid,
      collection: "site.standard.document",
      rkey,
      swapRecord: currentCid,
      record: payload,
    });
  });
});
