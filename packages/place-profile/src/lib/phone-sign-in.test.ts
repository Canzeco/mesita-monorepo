import { describe, expect, it } from "vitest";
import { parsePhone } from "./phone-sign-in";

const MX = { code: "MX", name: "Mexico", dial: "52" };
const US = { code: "US", name: "United States", dial: "1" };

describe("parsePhone with a pasted dial code (MESITA-6089)", () => {
  it("strips the dial code when the rest is a national number", () => {
    expect(parsePhone(MX, "+52 81 1234 5678")).toEqual({ ok: true, e164: "+528112345678", digits: "8112345678" });
    expect(parsePhone(MX, "+52 1 81 1234 5678")).toMatchObject({ ok: true, e164: "+528112345678" });
    expect(parsePhone(US, "1 415 555 0100")).toMatchObject({ ok: true, e164: "+14155550100" });
  });
  it("leaves a number that already fits, and still refuses a real overlong one", () => {
    expect(parsePhone(MX, "8112345678")).toMatchObject({ ok: true, e164: "+528112345678" });
    expect(parsePhone(MX, "52 81 1234 5678 99")).toMatchObject({ ok: false, code: "tooLongDigits" });
  });
});
