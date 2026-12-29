import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import {
  Client,
  XrpcResponseError,
  type DidString,
  type Infer,
  type InferRecordKey,
  type Main,
  type RecordSchema,
} from "@atproto/lex";
import { PasswordSession } from "@atproto/lex-password-session";
import { assertAtIdentifierString } from "@atproto/syntax";

import { prepareStandardSitePlan } from "./generate-standard-site-records.ts";
import { site } from "../src/lexicons/index.ts";
import { standardSite } from "../src/lib/standardSite.ts";
import { assertStandardSitePublisherDid } from "../src/lib/standardSiteAuth.ts";
import {
  syncStandardSiteDocuments,
  type StandardSiteDocumentCreate,
  type StandardSiteDocumentSyncResult,
} from "../src/lib/standardSiteDocumentSync.ts";
import {
  previewStandardSiteDocumentUpdate,
  selectStandardSiteDocumentUpdates,
  syncStandardSiteDocumentUpdates,
  type StandardSiteDocumentUpdateResult,
} from "../src/lib/standardSiteDocumentUpdate.ts";
import { inspectStandardSiteRecord } from "../src/lib/standardSiteInspection.ts";
import { syncStandardSitePublication } from "../src/lib/standardSitePublicationSync.ts";
import { readStandardSiteRecoveryJournal } from "../src/lib/standardSiteRecovery.ts";

function requiredEnvironmentVariable(value: string | undefined, name: string) {
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

export async function authenticateStandardSitePublisher() {
  const service = requiredEnvironmentVariable(
    process.env.ATPROTO_SERVICE_URL,
    "ATPROTO_SERVICE_URL",
  );
  const identifier = requiredEnvironmentVariable(
    process.env.ATPROTO_HANDLE,
    "ATPROTO_HANDLE",
  );
  const password = requiredEnvironmentVariable(
    process.env.ATPROTO_APP_PASSWORD,
    "ATPROTO_APP_PASSWORD",
  );
  const session = await PasswordSession.login({
    service,
    identifier,
    password,
  });

  assertStandardSitePublisherDid(session.did, standardSite.identity.did);
  return session;
}

export function parseSyncOptions(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      update: { type: "string", multiple: true, default: [] },
      write: { type: "boolean", default: false },
    },
  });

  if (values.update.includes("")) {
    throw new Error("--update needs the slug of a post");
  }

  return { write: values.write, updateIds: values.update };
}

function isRecordNotFoundError(error: unknown) {
  return error instanceof XrpcResponseError && error.error === "RecordNotFound";
}

export async function readStandardSiteRecord(
  client: Client,
  params: {
    repo: string;
    collection: "site.standard.document" | "site.standard.publication";
    rkey: string;
  },
) {
  try {
    assertAtIdentifierString(params.repo);
    const response = await client.getRecord(params.collection, params.rkey, {
      repo: params.repo,
    });
    return response.body;
  } catch (error) {
    if (isRecordNotFoundError(error)) {
      return undefined;
    }
    throw error;
  }
}

function getCompletedDocumentResults(error: unknown) {
  if (
    error instanceof Error &&
    "completedResults" in error &&
    Array.isArray(error.completedResults)
  ) {
    return error.completedResults as (
      StandardSiteDocumentSyncResult | StandardSiteDocumentUpdateResult
    )[];
  }

  return [];
}

function writeStatus(message: string) {
  // Keep human-readable status on stderr so stdout remains valid JSON for
  // redirection or other machine-readable consumers.
  process.stderr.write(`${message}\n`);
}

function createRecord<T extends RecordSchema<"tid">>(
  client: Client,
  publisherDid: DidString,
  record: unknown,
  rkey: InferRecordKey<T>,
  definition: {
    readonly main: Main<T>;
    readonly $parse: (value: unknown) => Infer<T>;
  },
) {
  const { $type: _type, ...input } = definition.$parse(record);

  return client.create(definition.main, input, {
    repo: publisherDid,
    rkey,
    validateRequest: true,
  });
}

export function replaceStandardSiteDocument(
  client: Client,
  publisherDid: DidString,
  record: unknown,
  rkey: string,
  currentCid: string,
) {
  const { $type: _type, ...input } = site.standard.document.$parse(record);

  return client.put(site.standard.document, input, {
    repo: publisherDid,
    rkey,
    swapRecord: currentCid,
    validateRequest: true,
  });
}

async function main() {
  const { write, updateIds } = parseSyncOptions(process.argv.slice(2));
  const isUpdate = updateIds.length > 0;
  await using session = await authenticateStandardSitePublisher();
  const plan = await prepareStandardSitePlan();
  const client = new Client(session);
  const readRecord = (params: Parameters<typeof readStandardSiteRecord>[1]) =>
    readStandardSiteRecord(client, params);

  if (updateIds.length > 0) {
    try {
      const result = await syncStandardSiteDocumentUpdates(
        plan.documents,
        { write, updateIds },
        session.did,
        {
          getRecord: readRecord,
          putRecord: (record, rkey, currentCid) =>
            replaceStandardSiteDocument(
              client,
              session.did,
              record,
              rkey,
              currentCid,
            ),
        },
      );

      if (result.documents) {
        const updated = result.documents.filter(
          ({ action }) => action === "update",
        );
        writeStatus(
          `WRITE: documents ${updated.length} updated, ${result.documents.length - updated.length} unchanged`,
        );
      } else {
        writeStatus(
          `DRY RUN: compared ${result.inspections.length} document records; no records were written`,
        );
      }

      console.log(JSON.stringify(result, null, 2));
    } catch (error) {
      if (write) {
        const completedDocuments = getCompletedDocumentResults(error);

        console.error(
          `WRITE STOPPED: ${completedDocuments.length} selected documents completed; rerun after resolving the reported error`,
        );
        console.log(JSON.stringify({ completedDocuments }, null, 2));
      }
      throw error;
    }
    return;
  }

  const documentsWithRecord = selectStandardSiteDocumentUpdates(
    plan.documents,
    plan.documents
      .filter((document) => document.action === "update")
      .map((document) => document.id),
  );
  const inspections = [];

  if (plan.publication.publicationAtUri) {
    inspections.push(
      await inspectStandardSiteRecord(
        {
          source: "publication configuration",
          atUri: plan.publication.publicationAtUri,
          collection: "site.standard.publication",
        },
        session.did,
        readRecord,
      ),
    );
  }

  for (const document of documentsWithRecord) {
    inspections.push(
      await previewStandardSiteDocumentUpdate(
        document,
        session.did,
        readRecord,
      ),
    );
  }

  if (write) {
    const documents: StandardSiteDocumentSyncResult[] = [];

    try {
      const documentCreates: StandardSiteDocumentCreate[] = plan.documents
        .filter((document) => document.action === "create")
        .map((document) => {
          if (!("sourcePath" in document) || !document.sourcePath) {
            throw new Error(`Missing source path for document ${document.id}`);
          }

          return {
            sourcePath: document.sourcePath,
            canonicalUrl: new URL(
              document.payload.path,
              standardSite.record.url,
            ).href,
            payload: document.payload,
          };
        });
      const documentServices = {
        getRecord: (rkey: string) =>
          readRecord({
            repo: session.did,
            collection: "site.standard.document",
            rkey,
          }),
        createRecord: (
          record: StandardSiteDocumentCreate["payload"],
          rkey: string,
        ) =>
          createRecord(
            client,
            session.did,
            record,
            rkey,
            site.standard.document,
          ),
      };
      const journal = await readStandardSiteRecoveryJournal();
      const pendingDocumentSourcePaths = new Set(
        journal.pendingCreates
          .filter((pending) => pending.collection === "site.standard.document")
          .map((pending) => pending.sourcePath),
      );
      const pendingDocumentCreates = documentCreates.filter((create) =>
        pendingDocumentSourcePaths.has(create.sourcePath),
      );
      const newDocumentCreates = documentCreates.filter(
        (create) => !pendingDocumentSourcePaths.has(create.sourcePath),
      );

      if (pendingDocumentSourcePaths.size > 0) {
        documents.push(
          ...(await syncStandardSiteDocuments(
            pendingDocumentCreates,
            session.did,
            documentServices,
          )),
        );
      }

      const publication = await syncStandardSitePublication(
        standardSite,
        session.did,
        {
          getRecord: (rkey) =>
            readRecord({
              repo: session.did,
              collection: "site.standard.publication",
              rkey,
            }),
          createRecord: (record, rkey) =>
            createRecord(
              client,
              session.did,
              record,
              rkey,
              site.standard.publication,
            ),
        },
      );

      documents.push(
        ...(await syncStandardSiteDocuments(
          newDocumentCreates,
          session.did,
          documentServices,
        )),
      );

      writeStatus(
        `WRITE: publication ${publication.action}; documents ${documents.length}`,
      );
      console.log(
        JSON.stringify({ plan, inspections, publication, documents }, null, 2),
      );
    } catch (error) {
      const completedDocuments = [
        ...documents,
        ...getCompletedDocumentResults(error),
      ];

      console.error(
        `WRITE STOPPED: ${completedDocuments.length} document records completed; rerun after resolving the reported error`,
      );
      console.log(JSON.stringify({ completedDocuments }, null, 2));
      throw error;
    }
    return;
  }

  writeStatus(
    `DRY RUN: authenticated Standard.site publisher ${session.did}; inspected ${inspections.length} configured records; no records were written`,
  );
  console.log(JSON.stringify({ plan, inspections }, null, 2));
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  await main();
}
