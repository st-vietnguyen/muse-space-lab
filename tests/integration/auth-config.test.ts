import { describe, expect, test, vi } from "vitest";

import {
  claimsOf,
  listMessages,
  MAIL_WAIT_MS,
  type MailMessage,
  OK_STATUS,
  requestCode,
  signInWithPassword,
  signUpWithPassword,
  uniqueEmail,
  verifyCode,
  waitForMessages,
} from "./auth-support.js";

// Spec 009 T001: the local sign-in service's settings in `supabase/config.toml`. The code email names MuseSpace and
// holds a 6-digit code, for a new and for a known address (FR-019); a password sign-up gives no session until the
// email is confirmed (FR-020). Every address is new to the service, so an earlier run changes nothing here.

const SUBJECT = "Your MuseSpace sign-in code";
const PRODUCT_NAME = "MuseSpace";
const CODE_PATTERN = /\b\d{6}\b/g;
const PASSWORD = "a-long-test-password-1";
const WRONG_CODE_STATUS = 403;
const UNCONFIRMED_SIGN_IN_STATUS = 400;
// The service refuses a second code for one address within `max_frequency` (1 s) with this status, and sends nothing.
const TOO_SOON_STATUS = 429;
const RETRY_WAIT_MS = 5000;
const RETRY_INTERVAL_MS = 300;
// Time for the requests to the service and to Mailpit around the waits.
const REQUESTS_ALLOWANCE_MS = 5000;
// A test's limit is above the sum of its waits, so a slow run fails with the wait's own message.
const ONE_MAIL_TEST_LIMIT_MS = MAIL_WAIT_MS + REQUESTS_ALLOWANCE_MS;
const TWO_MAILS_TEST_LIMIT_MS = 2 * MAIL_WAIT_MS + RETRY_WAIT_MS + REQUESTS_ALLOWANCE_MS;

// The message's code, after checking that it names the product and holds exactly one 6-digit number.
function codeOf(message: MailMessage) {
  expect(message.subject).toBe(SUBJECT);
  expect(message.text).toContain(PRODUCT_NAME);
  const codes = message.text.match(CODE_PATTERN) ?? [];
  expect(codes).toHaveLength(1);
  return codes[0] ?? "";
}

// Checks that the code signs the email in: the service answers with an access token whose sign-in method is an email
// code.
async function expectCodeSignIn(email: string, code: string) {
  const answer = await verifyCode(email, code);
  expect(answer.status).toBe(OK_STATUS);
  expect(typeof answer.body.access_token).toBe("string");
  expect(claimsOf(String(answer.body.access_token)).amr).toContainEqual(expect.objectContaining({ method: "otp" }));
}

// Asks for a code, again while the service answers that the last one was too recent.
function requestCodeOnceAllowed(email: string) {
  return vi.waitFor(
    async () => {
      const answer = await requestCode(email);
      if (answer.status === TOO_SOON_STATUS) throw new Error("The previous code is too recent");
      return answer;
    },
    { timeout: RETRY_WAIT_MS, interval: RETRY_INTERVAL_MS },
  );
}

describe("the code email of the sign-in service", () => {
  test(
    "should send one MuseSpace code email with a 6-digit code that signs in, to an address it has never seen",
    { timeout: ONE_MAIL_TEST_LIMIT_MS },
    async () => {
      const email = uniqueEmail("auth-config-new");

      const request = await requestCode(email);
      const messages = await waitForMessages(email, 1);

      expect(request.status).toBe(OK_STATUS);
      expect(messages).toHaveLength(1);
      const [message] = messages;
      if (message === undefined) throw new Error("No message to the new address");
      await expectCodeSignIn(email, codeOf(message));
      // Still one, so a second message that came later is caught too.
      expect(await listMessages(email)).toHaveLength(1);
    },
  );

  test(
    "should send a new MuseSpace code email with a 6-digit code that signs in, to an address it knows",
    { timeout: TWO_MAILS_TEST_LIMIT_MS },
    async () => {
      const email = uniqueEmail("auth-config-known");
      await requestCode(email);
      const [first] = await waitForMessages(email, 1);
      if (first === undefined) throw new Error("No first message");
      await expectCodeSignIn(email, codeOf(first));

      const request = await requestCodeOnceAllowed(email);
      const messages = await waitForMessages(email, 2);

      expect(request.status).toBe(OK_STATUS);
      expect(messages).toHaveLength(2);
      const [newest] = messages;
      if (newest === undefined) throw new Error("No second message");
      expect(newest.id).not.toBe(first.id);
      await expectCodeSignIn(email, codeOf(newest));
    },
  );

  test(
    "should not sign in with the code whose last digit is changed",
    { timeout: ONE_MAIL_TEST_LIMIT_MS },
    async () => {
      const email = uniqueEmail("auth-config-wrong");
      await requestCode(email);
      const [message] = await waitForMessages(email, 1);
      if (message === undefined) throw new Error("No message to the address");
      const code = codeOf(message);
      const wrongCode = `${code.slice(0, -1)}${(Number(code.at(-1)) + 1) % 10}`;

      const answer = await verifyCode(email, wrongCode);

      expect(wrongCode).toMatch(/^\d{6}$/);
      expect(wrongCode).not.toBe(code);
      expect(answer.status).toBe(WRONG_CODE_STATUS);
      expect(answer.body).not.toHaveProperty("access_token");
    },
  );
});

describe("a sign-up with a password", () => {
  test("should give no session for a fresh address, and no password sign-in before the email is confirmed", async () => {
    const email = uniqueEmail("auth-config-password");

    const signUp = await signUpWithPassword(email, PASSWORD);
    const signIn = await signInWithPassword(email, PASSWORD);

    expect(signUp.status).toBe(OK_STATUS);
    expect(signUp.body.email).toBe(email);
    expect(signUp.body).not.toHaveProperty("access_token");
    expect(signIn.status).toBe(UNCONFIRMED_SIGN_IN_STATUS);
    expect(signIn.body).not.toHaveProperty("access_token");
  });
});
