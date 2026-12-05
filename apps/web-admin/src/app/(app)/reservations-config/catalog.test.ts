import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  callMode,
  coerceConfig,
  DEFAULT_CONFIG,
  hoursAndMinutes,
  RETRY_BOUNDS,
  RETRY_SEED,
  retryDraftNumber,
  retryError,
  retryInvalid,
  testNumberInvalid,
  withCallMode,
} from "./catalog";
import { giveUpSentence } from "./faqs";

describe("coerceConfig", () => {
  it("drops the retired keys a stored row may still carry", () => {
    const cfg = coerceConfig({
      priority: ["phone"],
      disabled: ["phone"],
      attempts: 7,
      testCall: {
        enabled: false,
        number: "+525555555555",
        consumerNumber: "+520000000000",
      },
    }) as Record<string, unknown>;
    expect(cfg).not.toHaveProperty("priority");
    expect(cfg).not.toHaveProperty("disabled");
    expect(cfg).not.toHaveProperty("attempts");
    expect(cfg.testCall).toEqual({
      enabled: false,
      number: "+525555555555",
      target: "number",
    });
  });

  it("falls back to the seed for a limit of 0, -1 or NaN", () => {
    for (const bad of [0, -1, Number.NaN]) {
      const { limits } = coerceConfig({
        limits: {
          reschedulesPerTicketPerDay: bad,
          placeCallsPerPlacePerDay: bad,
        },
      });
      expect(limits.reschedulesPerTicketPerDay).toBe(
        DEFAULT_CONFIG.limits.reschedulesPerTicketPerDay,
      );
      expect(limits.placeCallsPerPlacePerDay).toBe(
        DEFAULT_CONFIG.limits.placeCallsPerPlacePerDay,
      );
    }
  });

  it("truncates a fractional limit", () => {
    const { limits } = coerceConfig({
      limits: {
        reschedulesPerTicketPerDay: 2.7,
        placeCallsPerPlacePerDay: 2.7,
      },
    });
    expect(limits.reschedulesPerTicketPerDay).toBe(2);
    expect(limits.placeCallsPerPlacePerDay).toBe(2);
  });

  // MESITA-5563: this page saves the whole blob, so a stored retry number it
  // misread would be written back over the live one.
  it("keeps a stored retry and seeds one that is missing or out of bounds", () => {
    expect(
      coerceConfig({ retry: { maxAttempts: 4, expireBeforeMinutes: 90 } })
        .retry,
    ).toEqual({ maxAttempts: 4, expireBeforeMinutes: 90 });
    expect(coerceConfig({}).retry).toEqual(DEFAULT_CONFIG.retry);
    expect(
      coerceConfig({ retry: { maxAttempts: 0, expireBeforeMinutes: 5000 } })
        .retry,
    ).toEqual(DEFAULT_CONFIG.retry);
  });

  it("returns the default config for a non-object input", () => {
    for (const raw of [null, undefined, "x", 42, ["phone"]]) {
      expect(coerceConfig(raw)).toBe(DEFAULT_CONFIG);
    }
  });
});

// MESITA-4149: the three call modes ride on testCall. Picking one must never
// lose the typed test number, and only the test-line mode needs it valid —
// otherwise switching to the guest's phone could block the save.
describe("call modes", () => {
  const t = {
    enabled: true,
    number: "+524445499597",
    target: "number" as const,
  };

  it("maps testCall to one of three modes and back", () => {
    expect(callMode(t)).toBe("number");
    expect(callMode(withCallMode(t, "guest"))).toBe("guest");
    expect(callMode(withCallMode(t, "production"))).toBe("production");
    expect(withCallMode(withCallMode(t, "guest"), "number")).toEqual(t);
    expect(withCallMode(t, "production").number).toBe(t.number);
  });

  it("needs a valid test number only in test-number mode", () => {
    const blank = { ...t, number: "" };
    expect(testNumberInvalid(blank)).toBe(true);
    expect(testNumberInvalid(withCallMode(blank, "guest"))).toBe(false);
    expect(testNumberInvalid(withCallMode(blank, "production"))).toBe(false);
  });

  it("reads a stored guest target; anything else is the test line", () => {
    expect(
      coerceConfig({ testCall: { enabled: true, number: "", target: "guest" } })
        .testCall.target,
    ).toBe("guest");
    expect(
      coerceConfig({ testCall: { enabled: true, number: "", target: "x" } })
        .testCall.target,
    ).toBe("number");
  });
});

// MESITA-5641: this page saves the whole config. If its copy of the retry
// seeds or bounds drifted from the Edge Functions' own, a stored number the
// server accepts would read here as out of range, show as the seed, and the
// next save would write the seed over the live number. The supabase side
// pins the same pair (_shared/reservations/reservations-config.test.ts); this
// half runs when only web-admin changes.
describe("the retry numbers' copy of the Edge Functions' constants", () => {
  const src = readFileSync(
    join(
      __dirname,
      "../../../../../../supabase/supabase/functions/_shared/reservations/reservations-config.ts",
    ),
    "utf8",
  );
  const block = (name: string) => {
    const start = src.search(new RegExp(`export const ${name}\\b[^=]*=\\s*\\{`));
    expect(start, `${name} not found in reservations-config.ts`).toBeGreaterThanOrEqual(0);
    return src.slice(start, src.indexOf(";", start));
  };

  it("holds RETRY_SEED equal", () => {
    const pairs = [...block("RETRY_SEED").matchAll(/(\w+):\s*(\d+)/g)];
    expect(pairs.length).toBeGreaterThan(0);
    expect(
      Object.fromEntries(pairs.map((m) => [m[1], Number(m[2])])),
    ).toEqual(RETRY_SEED);
  });

  it("holds RETRY_BOUNDS equal", () => {
    const pairs = [
      ...block("RETRY_BOUNDS").matchAll(
        /(\w+):\s*\{\s*min:\s*(\d+),\s*max:\s*(\d+)\s*\}/g,
      ),
    ];
    expect(pairs.length).toBeGreaterThan(0);
    expect(
      Object.fromEntries(
        pairs.map((m) => [m[1], { min: Number(m[2]), max: Number(m[3]) }]),
      ),
    ).toEqual(RETRY_BOUNDS);
  });

  it("shows every number the server accepts as stored, the bounds included", () => {
    for (const maxAttempts of [RETRY_BOUNDS.maxAttempts.min, RETRY_BOUNDS.maxAttempts.max]) {
      for (const expireBeforeMinutes of [
        RETRY_BOUNDS.expireBeforeMinutes.min,
        RETRY_BOUNDS.expireBeforeMinutes.max,
      ]) {
        const stored = { maxAttempts, expireBeforeMinutes };
        expect(coerceConfig({ retry: stored }).retry).toEqual(stored);
      }
    }
  });
});

// MESITA-5641: a retry number the save EF refuses never leaves the page. The
// client holds Save (and the save itself) on retryInvalid.
describe("a retry number outside its range", () => {
  it("blocks the save for either number, and only then", () => {
    expect(retryInvalid({ maxAttempts: 6, expireBeforeMinutes: 120 })).toBe(false);
    expect(retryInvalid({ maxAttempts: 1, expireBeforeMinutes: 0 })).toBe(false);
    expect(retryInvalid({ maxAttempts: 20, expireBeforeMinutes: 1440 })).toBe(false);
    expect(retryInvalid({ maxAttempts: 0, expireBeforeMinutes: 120 })).toBe(true);
    expect(retryInvalid({ maxAttempts: 21, expireBeforeMinutes: 120 })).toBe(true);
    expect(retryInvalid({ maxAttempts: 6, expireBeforeMinutes: 1441 })).toBe(true);
    expect(retryInvalid({ maxAttempts: 6.5, expireBeforeMinutes: 120 })).toBe(true);
    expect(retryInvalid({ maxAttempts: Number.NaN, expireBeforeMinutes: 120 })).toBe(true);
  });

  it("names the range on the field", () => {
    expect(retryError("maxAttempts", 21)).toBe("Enter a whole number from 1 to 20.");
    expect(retryError("expireBeforeMinutes", 5000)).toBe(
      "Enter a whole number from 0 to 1440.",
    );
    expect(retryError("maxAttempts", 20)).toBeNull();
  });

  it("keeps a typed number as typed, never clamped into the range", () => {
    expect(retryDraftNumber("50")).toBe(50);
    expect(retryDraftNumber("0")).toBe(0);
    expect(retryDraftNumber(" 90 ")).toBe(90);
    for (const raw of ["", "-1", "1.5", "abc", "1e3", "1234567"]) {
      expect(retryDraftNumber(raw), raw).toBeNull();
    }
  });
});

// MESITA-5641: the FAQ states the Give up number that is saved.
describe("the Give up sentence", () => {
  it("writes minutes as hours and minutes", () => {
    expect(hoursAndMinutes(90)).toBe("1 hour 30 minutes");
    expect(hoursAndMinutes(120)).toBe("2 hours");
    expect(hoursAndMinutes(60)).toBe("1 hour");
    expect(hoursAndMinutes(45)).toBe("45 minutes");
    expect(hoursAndMinutes(61)).toBe("1 hour 1 minute");
    expect(hoursAndMinutes(1440)).toBe("24 hours");
  });

  it("says 1 hour 30 minutes for 90, not 2 hours", () => {
    expect(giveUpSentence(90)).toContain("1 hour 30 minutes before its time");
    expect(giveUpSentence(90)).not.toContain("2 hours");
    expect(giveUpSentence(120)).toContain("2 hours before its time");
    expect(giveUpSentence(0)).toContain("at its time");
  });

  it("states no number when the config did not load", () => {
    expect(giveUpSentence(null)).not.toMatch(/\d/);
  });
});
