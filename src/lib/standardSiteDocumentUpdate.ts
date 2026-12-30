import { isDeepStrictEqual } from "node:util";

import { AtUri } from "@atproto/syntax";

import {
  readVerifiedStandardSiteRecord,
  type GetStandardSiteRecord,
} from "./standardSiteInspection.ts";
import type { StandardSiteDocumentPayload } from "./standardSitePayloads.ts";
import {
  readStandardSiteRecoveryJournal,
  standardSiteRecoveryJournalPath,
} from "./standardSiteRecovery.ts";

// The fields that come from the post. Every other field of a remote record,
// such as a cover image, is kept as it is.
const managedFields = [
  "site",
  "path",
  "title",
  "description",
  "publishedAt",
  "tags",
  "textContent",
] as const satisfies readonly (keyof StandardSiteDocumentPayload)[];

type RemoteDocument = Readonly<Record<string, unknown>>;

export type StandardSiteDocumentUpdate = {
  readonly id: string;
  readonly atUri: string;
  readonly payload: StandardSiteDocumentPayload;
};

type PlannedDocument = {
  readonly id: string;
  readonly action: string;
  readonly reason?: string;
  readonly documentAtUri?: string;
  readonly payload?: StandardSiteDocumentPayload;
};

type DocumentUpdateServices = {
  readonly getRecord: GetStandardSiteRecord;
  readonly putRecord: (
    record: RemoteDocument,
    rkey: string,
    currentCid: string,
  ) => Promise<{ readonly uri: string; readonly cid?: string }>;
};

export type StandardSiteDocumentUpdateResult =
  | {
      readonly action: "update";
      readonly id: string;
      readonly uri: string;
      readonly previousCid: string;
      readonly cid: string;
      readonly changedFields: readonly string[];
    }
  | {
      readonly action: "unchanged";
      readonly id: string;
      readonly uri: string;
      readonly cid: string;
    };

export function selectStandardSiteDocumentUpdates(
  documents: readonly PlannedDocument[],
  ids: readonly string[],
): StandardSiteDocumentUpdate[] {
  return [...new Set(ids)].map((id) => {
    const document = documents.find((candidate) => candidate.id === id);

    if (!document) {
      throw new Error(`${id} is not a published post`);
    }

    if (document.action === "skip") {
      throw new Error(
        `${id} cannot be updated: ${document.reason ?? "skipped"}`,
      );
    }

    if (!document.documentAtUri || !document.payload) {
      throw new Error(`${id} has no Standard.site record to update`);
    }

    return { id, atUri: document.documentAtUri, payload: document.payload };
  });
}

function findChangedFields(
  remote: RemoteDocument,
  payload: StandardSiteDocumentPayload,
) {
  return managedFields.filter(
    (field) => !isDeepStrictEqual(remote[field], payload[field]),
  );
}

function hasSamePath(
  remote: RemoteDocument,
  payload: StandardSiteDocumentPayload,
) {
  return remote.path === payload.path;
}

// Returns the lines that occur more often in `lines` than in `otherLines`.
function findExtraLines(
  lines: readonly string[],
  otherLines: readonly string[],
) {
  const unmatched = [...otherLines];

  return lines.filter((line) => {
    const matchIndex = unmatched.indexOf(line);

    if (matchIndex === -1) {
      return true;
    }

    unmatched.splice(matchIndex, 1);
    return false;
  });
}

function describeChange(
  field: (typeof managedFields)[number],
  remote: RemoteDocument,
  payload: StandardSiteDocumentPayload,
) {
  const before = remote[field];
  const after = payload[field];

  if (field !== "textContent") {
    return { field, before, after };
  }

  // The text of a post is long, so list only the lines that differ.
  const beforeLines = typeof before === "string" ? before.split("\n") : [];
  const afterLines = payload.textContent?.split("\n") ?? [];
  const removed = findExtraLines(beforeLines, afterLines);
  const added = findExtraLines(afterLines, beforeLines);
  const isReordered = removed.length === 0 && added.length === 0;

  return { field, removed, added, ...(isReordered ? { isReordered } : {}) };
}

async function readRemoteDocument(
  update: StandardSiteDocumentUpdate,
  publisherDid: string,
  getRecord: GetStandardSiteRecord,
) {
  const remote = await readVerifiedStandardSiteRecord(
    {
      source: update.id,
      atUri: update.atUri,
      collection: "site.standard.document",
    },
    publisherDid,
    getRecord,
  );

  // The Lexicon check in readVerifiedStandardSiteRecord ensures an object.
  return remote
    ? { cid: remote.cid, value: remote.value as RemoteDocument }
    : undefined;
}

export async function previewStandardSiteDocumentUpdate(
  update: StandardSiteDocumentUpdate,
  publisherDid: string,
  getRecord: GetStandardSiteRecord,
) {
  const remote = await readRemoteDocument(update, publisherDid, getRecord);
  const reference = {
    source: update.id,
    atUri: update.atUri,
    collection: "site.standard.document" as const,
  };

  if (!remote) {
    return { ...reference, status: "missing" as const };
  }

  return {
    ...reference,
    // Write mode refuses a record with another path.
    status: hasSamePath(remote.value, update.payload)
      ? ("found" as const)
      : ("path mismatch" as const),
    cid: remote.cid,
    changes: findChangedFields(remote.value, update.payload).map((field) =>
      describeChange(field, remote.value, update.payload),
    ),
  };
}

async function readUpdatableDocument(
  update: StandardSiteDocumentUpdate,
  publisherDid: string,
  getRecord: GetStandardSiteRecord,
) {
  const remote = await readRemoteDocument(update, publisherDid, getRecord);

  if (!remote) {
    throw new Error(`${update.id} has no remote record to update`);
  }

  // A wrong AT-URI in the frontmatter must not overwrite another post's record.
  if (!hasSamePath(remote.value, update.payload)) {
    throw new Error(
      `${update.id} AT-URI identifies the record for ${String(remote.value.path)}, expected ${update.payload.path}`,
    );
  }

  return remote;
}

function mergeRecord(
  remote: RemoteDocument,
  payload: StandardSiteDocumentPayload,
): RemoteDocument {
  const managedFieldNames: readonly string[] = managedFields;
  const unmanagedEntries = Object.entries(remote).filter(
    ([field]) => !managedFieldNames.includes(field),
  );

  return { ...Object.fromEntries(unmanagedEntries), ...payload };
}

async function updateDocument(
  update: StandardSiteDocumentUpdate,
  publisherDid: string,
  services: DocumentUpdateServices,
): Promise<StandardSiteDocumentUpdateResult> {
  const remote = await readUpdatableDocument(
    update,
    publisherDid,
    services.getRecord,
  );
  const changedFields = findChangedFields(remote.value, update.payload);

  if (changedFields.length === 0) {
    return {
      action: "unchanged",
      id: update.id,
      uri: update.atUri,
      cid: remote.cid,
    };
  }

  const updated = await services.putRecord(
    mergeRecord(remote.value, update.payload),
    new AtUri(update.atUri).rkey,
    remote.cid,
  );

  if (updated.uri !== update.atUri || !updated.cid) {
    throw new Error(
      `Updated document ${update.id} returned URI ${updated.uri} and CID ${updated.cid ?? "missing"}; expected URI ${update.atUri} and a CID`,
    );
  }

  return {
    action: "update",
    id: update.id,
    uri: updated.uri,
    previousCid: remote.cid,
    cid: updated.cid,
    changedFields,
  };
}

export async function updateStandardSiteDocuments(
  updates: readonly StandardSiteDocumentUpdate[],
  publisherDid: string,
  services: DocumentUpdateServices,
) {
  // Check every record before the first write, so that a wrong selection
  // changes nothing.
  for (const update of updates) {
    await readUpdatableDocument(update, publisherDid, services.getRecord);
  }

  const results: StandardSiteDocumentUpdateResult[] = [];

  for (const update of updates) {
    try {
      results.push(await updateDocument(update, publisherDid, services));
    } catch (error) {
      if (error instanceof Error && Object.isExtensible(error)) {
        Object.defineProperty(error, "completedResults", {
          enumerable: true,
          value: [...results],
        });
      }

      throw error;
    }
  }

  return results;
}

export async function syncStandardSiteDocumentUpdates(
  documents: readonly PlannedDocument[],
  options: { readonly write: boolean; readonly updateIds: readonly string[] },
  publisherDid: string,
  services: DocumentUpdateServices,
  journalPath = standardSiteRecoveryJournalPath,
) {
  const updates = selectStandardSiteDocumentUpdates(
    documents,
    options.updateIds,
  );
  const inspections = [];

  for (const update of updates) {
    inspections.push(
      await previewStandardSiteDocumentUpdate(
        update,
        publisherDid,
        services.getRecord,
      ),
    );
  }

  if (!options.write) {
    return { inspections };
  }

  const journal = await readStandardSiteRecoveryJournal(journalPath);

  if (journal.pendingCreates.length > 0) {
    throw new Error(
      "Pending creates must be reconciled before updates; run standard-site:sync --write without --update first",
    );
  }

  return {
    inspections,
    documents: await updateStandardSiteDocuments(
      updates,
      publisherDid,
      services,
    ),
  };
}
