import { vi } from "vitest";

import type { ExhibitionStore } from "../../apps/api/src/exhibitions/exhibitions.js";
import type { MediaStore } from "../../apps/api/src/media/media.js";
import type { OneAtATime } from "../../apps/api/src/media/one-at-a-time.js";
import type { MediaStorage } from "../../apps/api/src/media/storage.js";
import type { buildServer } from "../../apps/api/src/server.js";
import type { Me, RefusalResult } from "../../packages/contracts/src/index.js";

// Spec 009: a token's claims for the unit tests of `apps/api`, given by a stub verifier, typed `unknown` like anything
// read from a token.

export const SIGNED_IN_USER_ID = "248905a2-ab74-4aae-84a4-f512482871a9";

// The claims of a sign-in by an email one-time code that the server accepts (FR-010, FR-011).
export const acceptedClaims = (email: string) => ({
  role: "authenticated",
  sub: SIGNED_IN_USER_ID,
  email,
  is_anonymous: false,
  amr: [{ method: "otp", timestamp: 1797219271 }],
});

// A stub verifier that gives these claims for any token.
export const verifierGiving = (claims: unknown) =>
  vi.fn<(token: string) => Promise<unknown>>(() => Promise.resolve(claims));

// A stub of the server's sign-in check that gives `result` for any header.
export const authenticateGiving = (result: Me | RefusalResult) =>
  vi.fn<(authorization: string | undefined) => Promise<Me | RefusalResult>>(() => Promise.resolve(result));

// Spec 010: a stub exhibition store whose functions record their calls. Each does what `functions` gives for it; one
// not given rejects, so `exhibitionStoreWith()` is the store of a server whose tests never reach the exhibitions.
export const exhibitionStoreWith = (functions: Partial<ExhibitionStore> = {}) => {
  const unexpected = (name: keyof ExhibitionStore) => () =>
    Promise.reject(new Error(`The exhibition store's ${name} was not expected to be called`));
  return {
    list: vi.fn<ExhibitionStore["list"]>(functions.list ?? unexpected("list")),
    create: vi.fn<ExhibitionStore["create"]>(functions.create ?? unexpected("create")),
    read: vi.fn<ExhibitionStore["read"]>(functions.read ?? unexpected("read")),
    change: vi.fn<ExhibitionStore["change"]>(functions.change ?? unexpected("change")),
    remove: vi.fn<ExhibitionStore["remove"]>(functions.remove ?? unexpected("remove")),
  };
};

// Spec 011: stubs of the media store and the storage whose functions record their calls, as `exhibitionStoreWith`:
// each does what `functions` gives for it, and one not given fails. `mediaWith()` is the media of a server whose tests
// never reach the images: a store, a storage and a queue that fail any call, and the real clock.
export const mediaStoreWith = (functions: Partial<MediaStore> = {}) => {
  const unexpected = (name: keyof MediaStore) => () =>
    Promise.reject(new Error(`The media store's ${name} was not expected to be called`));
  return {
    list: vi.fn<MediaStore["list"]>(functions.list ?? unexpected("list")),
    read: vi.fn<MediaStore["read"]>(functions.read ?? unexpected("read")),
    pendingOver: vi.fn<MediaStore["pendingOver"]>(functions.pendingOver ?? unexpected("pendingOver")),
    settle: vi.fn<MediaStore["settle"]>(functions.settle ?? unexpected("settle")),
    requestUpload: vi.fn<MediaStore["requestUpload"]>(functions.requestUpload ?? unexpected("requestUpload")),
    beginProcessing: vi.fn<MediaStore["beginProcessing"]>(functions.beginProcessing ?? unexpected("beginProcessing")),
    finish: vi.fn<MediaStore["finish"]>(functions.finish ?? unexpected("finish")),
  };
};

export const mediaStorageWith = (functions: Partial<MediaStorage> = {}) => {
  const unexpected = (name: keyof MediaStorage) => () =>
    Promise.reject(new Error(`The storage's ${name} was not expected to be called`));
  return {
    uploadAddressOf: vi.fn<MediaStorage["uploadAddressOf"]>(functions.uploadAddressOf ?? unexpected("uploadAddressOf")),
    sizeOf: vi.fn<MediaStorage["sizeOf"]>(functions.sizeOf ?? unexpected("sizeOf")),
    readOriginal: vi.fn<MediaStorage["readOriginal"]>(functions.readOriginal ?? unexpected("readOriginal")),
    writeCopy: vi.fn<MediaStorage["writeCopy"]>(functions.writeCopy ?? unexpected("writeCopy")),
    publicUrlOf: vi.fn<MediaStorage["publicUrlOf"]>(
      functions.publicUrlOf ??
        (() => {
          throw new Error("The storage's publicUrlOf was not expected to be called");
        }),
    ),
  };
};

const unexpectedQueue: OneAtATime = {
  run: () => Promise.reject(new Error("The processing queue was not expected to be used")),
};

/** The `media` option of `buildServer`: the parts given, and for each one not given a stub that fails any call. */
export const mediaWith = ({
  store = mediaStoreWith(),
  storage = mediaStorageWith(),
  queue = unexpectedQueue,
  now = () => new Date(),
}: { store?: MediaStore; storage?: MediaStorage; queue?: OneAtATime; now?: () => Date } = {}) => ({
  store,
  storage,
  queue,
  now,
});

// Spec 010, shared since spec 011: requests to a server built in the test, with the sign-in header, and what the route
// tests check of them.

export const AUTHORIZATION = "Bearer a-token-from-the-sign-in-service";
export const JSON_TYPE = "application/json";
// Over Fastify's default body limit (1 MiB), and over any limit up to 2 MiB.
export const OVERSIZED_LENGTH = 2 * 1024 * 1024;

type Server = ReturnType<typeof buildServer>;
type RouteRequest = { method: "GET" | "POST" | "PUT" | "DELETE"; url: string; body?: Record<string, unknown> };

/** The request with the sign-in header; a body is sent as JSON. */
export const send = (server: Server, { method, url, body }: RouteRequest) =>
  server.inject({
    method,
    url,
    headers: { authorization: AUTHORIZATION },
    ...(body === undefined ? {} : { payload: body }),
  });

/** The request with the sign-in header and a body sent as it is, with its content type. */
export const sendRaw = (
  server: Server,
  { method, url, payload, contentType }: { method: "POST" | "PUT"; url: string; payload: string; contentType: string },
) => server.inject({ method, url, headers: { authorization: AUTHORIZATION, "content-type": contentType }, payload });

/** The calls the stubs got, all their functions together. */
export const callCountOf = (...stubs: Array<Record<string, { mock: { calls: unknown[] } }>>) =>
  stubs.reduce(
    (count, stub) => count + Object.values(stub).reduce((sum, stubFunction) => sum + stubFunction.mock.calls.length, 0),
    0,
  );

/** A store function that answers the fault. */
export const resolvingFault =
  <Fault>(fault: Fault) =>
  () =>
    Promise.resolve({ fault });

/** Bodies the server cannot read as one JSON object, made from a valid body of the route. */
export const unreadableBodiesOf = (body: Record<string, unknown>) => [
  { case: "a body that is not JSON", payload: '{"title": "Spring', contentType: JSON_TYPE },
  { case: "an empty body with a JSON content type", payload: "", contentType: JSON_TYPE },
  { case: "JSON null", payload: "null", contentType: JSON_TYPE },
  { case: "a JSON array", payload: JSON.stringify([body]), contentType: JSON_TYPE },
  {
    case: "a body with a __proto__ field",
    payload: `{"__proto__":{"status":"published"},${JSON.stringify(body).slice(1)}`,
    contentType: JSON_TYPE,
  },
  {
    case: "a body in a content type the server does not read",
    payload: JSON.stringify(body),
    contentType: "application/xml",
  },
  { case: "a JSON body sent as plain text", payload: JSON.stringify(body), contentType: "text/plain" },
  {
    case: "a body over the size limit",
    payload: JSON.stringify({ ...body, description: "d".repeat(OVERSIZED_LENGTH) }),
    contentType: JSON_TYPE,
  },
];

// Spec 012: the time an audio test gives the processing of an original, and what a test that measures one may take.

/** An attempt's whole 10 minutes, more than any measuring test takes. */
export const AMPLE_TIME_MS = 600_000;

/** A test that starts a worker thread, which loads its reader: slow on a busy machine. */
export const WORKER_TEST_LIMIT_MS = 30_000;
