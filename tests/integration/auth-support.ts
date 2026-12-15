import { randomBytes } from "node:crypto";

import { inject, vi } from "vitest";

// Spec 009: the local sign-in service and its mail, reached by `fetch` (`tests/` may not import `@supabase/`, rule
// `supabase-only-api-and-sign-in`). Addresses and keys come from `inject("localSupabase")`.

export type AuthAnswer = { status: number; body: Record<string, unknown> };
export type MailMessage = { id: string; subject: string; text: string };
export type SignedInUser = { accessToken: string; userId: string };

const EMAIL_DOMAIN = "example.com";
export const MAIL_WAIT_MS = 5000;
const MAIL_POLL_MS = 100;
export const OK_STATUS = 200;
const PASSWORD = "a-long-test-password-2";

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

async function readJson(response: Response) {
  const body: unknown = await response.json().catch(() => undefined);
  return asRecord(body);
}

// An address no other test and no earlier run has used.
export function uniqueEmail(label: string) {
  return `${label}-${randomBytes(6).toString("hex")}@${EMAIL_DOMAIN}`;
}

// Values the tests of one file leave in the database: `keep` keeps one and gives it back, `takeKept` hands over those
// kept since the last call, for the file to remove after a test.
function keptValues() {
  const kept: string[] = [];
  return {
    keep: (value: string) => {
      kept.push(value);
      return value;
    },
    takeKept: () => kept.splice(0),
  };
}

// Unique addresses for the tests of one file: `newEmail` makes one and keeps it, `takeUsedEmails` hands over those
// made since the last call, for the file to remove after a test.
export function trackedEmails() {
  const { keep, takeKept } = keptValues();
  return { newEmail: (label: string) => keep(uniqueEmail(label)), takeUsedEmails: takeKept };
}

// The creator records' user ids of the tests of one file: `keepUserId` keeps one and gives it back,
// `takeUsedUserIds` hands over those kept since the last call, for the file to remove after a test.
export function trackedUserIds() {
  const { keep, takeKept } = keptValues();
  return { keepUserId: keep, takeUsedUserIds: takeKept };
}

// One request to the sign-in service with the public key, as the website makes it; with `isAdmin`, also with the
// service role key, which the admin API asks for.
async function callAuth(path: string, body: Record<string, unknown>, { isAdmin = false } = {}): Promise<AuthAnswer> {
  const { apiUrl, anonKey, serviceRoleKey } = inject("localSupabase");
  const adminHeaders: Record<string, string> = isAdmin ? { Authorization: `Bearer ${serviceRoleKey}` } : {};
  const response = await fetch(`${apiUrl}/auth/v1${path}`, {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json", ...adminHeaders },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await readJson(response) };
}

// Asks for a code by email; the service creates the user for an address it has not seen.
export const requestCode = (email: string) => callAuth("/otp", { email, create_user: true });

export const verifyCode = (email: string, code: string) => callAuth("/verify", { type: "email", email, token: code });

export const signUpWithPassword = (email: string, password: string) => callAuth("/signup", { email, password });

export const signInWithPassword = (email: string, password: string) =>
  callAuth("/token?grant_type=password", { email, password });

// The access token of a session and the user id the sign-in service gave with it. Neither is ever in an error.
function signedInUserOf(answer: AuthAnswer): SignedInUser {
  const user = asRecord(answer.body.user);
  if (answer.status !== OK_STATUS || typeof answer.body.access_token !== "string" || typeof user.id !== "string") {
    throw new Error(`The sign-in service gave no session (status ${answer.status})`);
  }
  return { accessToken: answer.body.access_token, userId: user.id };
}

// A sign-in by an email code, as the website makes it, without an email: the admin API makes the code
// (`generate_link`), which is verified like a typed one. The service creates the user for an address it has not seen.
export async function codeToken(email: string) {
  const link = await callAuth("/admin/generate_link", { type: "magiclink", email }, { isAdmin: true });
  if (typeof link.body.email_otp !== "string") throw new Error(`The admin API gave no code (status ${link.status})`);
  return signedInUserOf(await verifyCode(email, link.body.email_otp));
}

// A password sign-in of a user the admin API made with the email already confirmed.
export async function passwordToken(email: string) {
  const created = await callAuth("/admin/users", { email, password: PASSWORD, email_confirm: true }, { isAdmin: true });
  if (created.status !== OK_STATUS) throw new Error(`The admin API made no user (status ${created.status})`);
  return signedInUserOf(await signInWithPassword(email, PASSWORD));
}

// The payload of a token, read without checking its signature.
export function claimsOf(token: string) {
  const payload = token.split(".")[1] ?? "";
  return asRecord(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
}

// A forgery: the token's header and payload with the signature of another token.
export function withSignatureOf(token: string, otherToken: string) {
  const [header = "", payload = ""] = token.split(".");
  const otherSignature = otherToken.split(".")[2] ?? "";
  return [header, payload, otherSignature].join(".");
}

async function readMail(path: string) {
  const { mailUrl } = inject("localSupabase");
  return readJson(await fetch(`${mailUrl}/api/v1${path}`));
}

// The messages Mailpit holds for the address, the newest first.
export async function listMessages(email: string): Promise<MailMessage[]> {
  const search = await readMail(`/search?query=${encodeURIComponent(`to:"${email}"`)}`);
  const summaries = Array.isArray(search.messages) ? search.messages.map(asRecord) : [];
  // `Created` is an ISO time, so the text order is the time order.
  summaries.sort((first, second) => String(second.Created).localeCompare(String(first.Created)));
  return Promise.all(
    summaries.map(async (summary) => {
      const message = await readMail(`/message/${encodeURIComponent(String(summary.ID))}`);
      return { id: String(message.ID), subject: String(message.Subject), text: String(message.Text) };
    }),
  );
}

// Waits until Mailpit holds at least `count` messages for the address, and returns them all, the newest first.
export function waitForMessages(email: string, count: number) {
  return vi.waitFor(
    async () => {
      const messages = await listMessages(email);
      if (messages.length < count) throw new Error(`${messages.length} of ${count} messages to ${email} so far`);
      return messages;
    },
    { timeout: MAIL_WAIT_MS, interval: MAIL_POLL_MS },
  );
}
