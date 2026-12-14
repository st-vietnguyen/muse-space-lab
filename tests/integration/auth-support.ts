import { randomBytes } from "node:crypto";

import { inject, vi } from "vitest";

// Spec 009: the local sign-in service and its mail, reached by `fetch` (`tests/` may not import `@supabase/`, rule
// `supabase-only-api-and-sign-in`). Addresses and keys come from `inject("localSupabase")`.

export type AuthAnswer = { status: number; body: Record<string, unknown> };
export type MailMessage = { id: string; subject: string; text: string };

const EMAIL_DOMAIN = "example.com";
export const MAIL_WAIT_MS = 5000;
const MAIL_POLL_MS = 100;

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

// One request to the sign-in service with the public key, as the website makes it.
async function callAuth(path: string, body: Record<string, unknown>): Promise<AuthAnswer> {
  const { apiUrl, anonKey } = inject("localSupabase");
  const response = await fetch(`${apiUrl}/auth/v1${path}`, {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json" },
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

// The payload of a token, read without checking its signature.
export function claimsOf(token: string) {
  const payload = token.split(".")[1] ?? "";
  return asRecord(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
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
