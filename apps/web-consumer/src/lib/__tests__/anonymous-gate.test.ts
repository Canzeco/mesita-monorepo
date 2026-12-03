import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anonymousGate, saveSignIntent, takeSignIntent } from "@/lib/anonymous";

// MESITA-4246: what a visitor without an onboarded account may call. No
// social event, no paid Google call and no write leaves; an action sends
// them to Sign.

describe("anonymousGate", () => {
  it("a member passes everything", () => {
    expect(anonymousGate("member", "consumer-voucher-buy", {}).kind).toBe("pass");
  });

  it("an anonymous visitor reads the public places and Social", () => {
    for (const fn of ["consumer-place-get", "consumer-activity-list", "consumer-premier-ad-record"]) {
      expect(anonymousGate("anonymous", fn, {}).kind).toBe("pass");
    }
  });

  // MESITA-4317: a visitor with no session got "Your session expired" from
  // the bar's profile read. Without a session it never leaves; with one (a
  // signed-in visitor not yet onboarded) Onboard still reads and writes it.
  it("a session-only call never leaves without a session", () => {
    for (const v of ["anonymous", "unknown"] as const) {
      expect(anonymousGate(v, "consumer-profile-get", {}, false)).toEqual({ kind: "quiet", answer: null });
    }
    expect(anonymousGate("anonymous", "consumer-profile-update", {}, true).kind).toBe("pass");
  });

  // MESITA-4326: a signed-out open counts as a view with no person.
  it("a signed-out view goes through; a save still asks to sign in", () => {
    expect(anonymousGate("anonymous", "consumer-activity-track", { kind: "viewed", place_id: "p" }).kind).toBe("pass");
    expect(anonymousGate("anonymous", "consumer-activity-track", { kind: "saved", place_id: "p" }).kind).toBe("sign");
  });

  it("tracking, paid Google calls and member reads never leave", () => {
    for (const fn of [
      "consumer-event-track",
      "consumer-places-suggest",
      "consumer-geocode-reverse",
      "consumer-wallet-get",
      // An unlisted name (built, so the EF-name scan skips it).
      ["consumer", "web", "unlisted"].join("-"),
    ]) {
      expect(anonymousGate("anonymous", fn, {}).kind, fn).toBe("quiet");
    }
    expect(anonymousGate("anonymous", "consumer-activity-track", { kind: "unknown-kind", place_id: "p" }).kind).toBe("quiet");
  });

  it("a save or a buy sends the visitor to Sign; the save is kept", () => {
    expect(anonymousGate("anonymous", "consumer-activity-track", { kind: "saved", place_id: "p1" })).toEqual({
      kind: "sign",
      intent: { kind: "save", placeId: "p1" },
    });
    expect(anonymousGate("anonymous", "consumer-voucher-buy", {}).kind).toBe("sign");
  });

  it("an unknown viewer (failed profile read) still acts; only tracking is quiet", () => {
    expect(anonymousGate("unknown", "consumer-voucher-buy", {}).kind).toBe("pass");
    expect(anonymousGate("unknown", "consumer-event-track", {}).kind).toBe("quiet");
  });
});

describe("the sign intent", () => {
  // An in-memory sessionStorage, whatever the test environment provides.
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is read once", () => {
    saveSignIntent({ kind: "save", placeId: "p1" });
    expect(takeSignIntent()).toEqual({ kind: "save", placeId: "p1" });
    expect(takeSignIntent()).toBeNull();
  });

  it("expires after 30 minutes", () => {
    sessionStorage.setItem("mesita.signIntent", JSON.stringify({ kind: "save", placeId: "p1", at: Date.now() - 31 * 60_000 }));
    expect(takeSignIntent()).toBeNull();
  });
});
