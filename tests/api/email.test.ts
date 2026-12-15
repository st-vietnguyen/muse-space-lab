import { describe, expect, test } from "vitest";

import { emailSchema } from "../../apps/api/src/creators/email.js";

// Spec 009 T002: an email is the same person in any letter case and with spaces around it (FR-012, FR-017); the
// owner's command and the creator store compare and store it in this one form.

describe("emailSchema", () => {
  test("should turn an email with capital letters and spaces around it into the lower-case address without spaces", () => {
    expect(emailSchema.parse(" Ana@Example.COM ")).toBe("ana@example.com");
  });

  test.each(["", "   ", "ana", "ana@", "@example.com", "a b@example.com"])("should refuse %j", (value) => {
    expect(emailSchema.safeParse(value).success).toBe(false);
  });
});
