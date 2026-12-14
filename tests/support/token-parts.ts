// Shared by the integration tests (Vitest) and the browser tests (Playwright), so it imports neither.

/** One dot-separated part of a token shaped like the sign-in service's: `value` as JSON in base64url. */
export const encodePart = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
