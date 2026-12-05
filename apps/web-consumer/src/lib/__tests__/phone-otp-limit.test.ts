// MESITA-5758 (auth): the SMS hook's per-number refusal reaches the guest as
// the wait, not as the generic "Too many attempts" every other 429 gets.
import { describe, expect, it } from "vitest";
import { otpErrorMessage, signInLimitWait } from "@/lib/phone-otp";

const refusal = {
  status: 429,
  code: null,
  message: "Too many codes for this number. Try again in 42 minutes.",
};

describe("the per-number sign-in code limit", () => {
  it("reads the hook's wait, and only from the hook's refusal", () => {
    expect(signInLimitWait(refusal)).toBe(42);
    expect(
      signInLimitWait({ status: 429, message: "Too many codes for this number. Try again in an hour." }),
    ).toBeNull();
    expect(signInLimitWait({ status: 429, message: "Request rate limit reached" })).toBeUndefined();
  });

  it("says the wait in the guest's language", () => {
    expect(otpErrorMessage(refusal)).toContain("42 minutes");
    expect(otpErrorMessage(refusal, 6, "es-MX")).toContain("42 minutos");
    expect(otpErrorMessage({ status: 429, message: "Request rate limit reached" })).toBe(
      "Too many attempts. Wait a few minutes and try again.",
    );
  });
});
