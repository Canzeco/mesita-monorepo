import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { consumerSchema } from "./api";
import { readLink } from "./links";
import { COUNTRIES, countryOf } from "./countries";
import { authMessage, gateOf, phoneOf, SIGNED_OUT, toE164, type Profile, type Session } from "./model";
import { isAppPath, ME_PAGES, ROUTE_GROUPS } from "./routes";

const ANA: Profile = {
  id: "g1", firstName: "Ana", lastName: "López", sex: "female", birthYear: 1990, birthday: null, phone: null,
  phoneVerified: false, instagramHandle: null, instagramProvedAt: null, instagramVipStatus: null, instagramFollowers: null, fullName: null, avatarUrl: null, socialLevel: null, socialLock: null, usePhoto: false, instagramPhotoState: null, locale: null,
};
const at = (patch: Partial<Session>): Session => ({ ...SIGNED_OUT, settled: true, ...patch });

describe("the gate", () => {
  test("starts until the device's own storage has answered, whatever else is true", () => {
    expect(gateOf({ ...SIGNED_OUT, updateRequired: true }, undefined)).toBe("starting");
  });
  test("a visitor is in the open gate", () => {
    expect(gateOf(at({}), undefined)).toBe("open");
  });
  test("a member with a whole profile is in the open gate", () => {
    expect(gateOf(at({ guestId: "g1" }), ANA)).toBe("open");
  });
  test.each(["firstName", "sex", "birthYear"] as const)("a read profile with no %s is onboarding", (key) => {
    expect(gateOf(at({ guestId: "g1" }), { ...ANA, [key]: null })).toBe("onboarding");
  });
  // MESITA-6256: onboarding asks no last name; the booking does.
  test("a read profile with no last name is open", () => {
    expect(gateOf(at({ guestId: "g1" }), { ...ANA, lastName: null })).toBe("open");
  });
  test("a sex a newer backend sends is not a missing one's twin: it asks again", () => {
    expect(gateOf(at({ guestId: "g1" }), { ...ANA, sex: "unknown" })).toBe("onboarding");
  });
  test("a failed profile read never sends anyone to onboarding", () => {
    expect(gateOf(at({ guestId: "g1" }), undefined)).toBe("open");
  });
  test("sign-in saying onboarded: false is onboarding until a profile is read", () => {
    expect(gateOf(at({ guestId: "g1", onboarded: false }), undefined)).toBe("onboarding");
    expect(gateOf(at({ guestId: "g1", onboarded: false }), ANA)).toBe("open");
  });
  test("the higher gate wins", () => {
    const all = at({ guestId: "g1", onboarded: false, suspended: "No.", updateRequired: true });
    expect(gateOf(all, undefined)).toBe("update");
    expect(gateOf({ ...all, updateRequired: false }, undefined)).toBe("suspended");
  });
});

test("a profile keeps only what it can read", () => {
  expect(consumerSchema.parse({ id: "g1", first_name: "Ana", birth_year: "1990", new_field: {} })).toMatchObject({
    id: "g1", firstName: "Ana", birthYear: null, instagramHandle: null, instagramProvedAt: null, instagramVipStatus: null, instagramFollowers: null, fullName: null, avatarUrl: null, socialLevel: null, socialLock: null, usePhoto: false, instagramPhotoState: null, locale: null,
  });
  expect(consumerSchema.safeParse({ first_name: "Ana" }).success).toBe(false);
});

test("a phone number is sent whole or not at all", () => {
  expect(COUNTRIES[0][0]).toBe("MX");
  expect(countryOf("MX")).toMatchObject({ dial: "52", flag: "🇲🇽" });
  expect(toE164("+52 55 1234 5678")).toBe("+525512345678");
  expect(toE164("+1 (415) 555-0100")).toBe("+14155550100");
  for (const bad of ["55 1234 5678", "+52 55", "+52 1 55 1234 5678", "", "+", "+0012345678"]) expect(toE164(bad)).toBeNull();
  // The web's rule (MESITA-5987): Mexico's old 1 and 044/045 prefixes go, a short number is never texted.
  expect(phoneOf(countryOf("MX"), "1 55 1234 5678")).toEqual({ e164: "+525512345678" });
  expect(phoneOf(countryOf("MX"), "044 55 1234 5678")).toEqual({ e164: "+525512345678" });
  expect(phoneOf(countryOf("GB"), "07700 900123")).toEqual({ e164: "+447700900123" });
  expect(phoneOf(countryOf("MX"), "55 1234")).toEqual({ error: "That number is too short — Mexico numbers have 10 digits." });
  expect(phoneOf(countryOf("MX"), "+52 55 1234 5678")).toEqual({ e164: "+525512345678" });
});

test("a wrong or expired code says so, and only a code refusal does", () => {
  const wrong = authMessage({ code: "otp_expired", message: "Token has expired or is invalid" });
  expect(wrong).toBe("That code isn't right or has expired. Check the 6 digits or ask for a new one.");
  expect(authMessage({ message: "Invalid token" })).toBe("That code isn't right. Check the 6 digits and try again.");
  expect(authMessage({ status: 429 })).not.toBe(wrong);
  // A failed send or a switched-off sign-in never reads as a wrong code (MESITA-5987).
  expect(authMessage({ code: "sms_send_failed", message: "Error sending confirmation OTP to provider" })).toBe(
    "We couldn't send the code. Check the number and try again.",
  );
  expect(authMessage({ code: "otp_disabled", message: "Signups not allowed for otp" })).not.toBe(wrong);
  expect(authMessage({ code: "phone_exists" })).toBe("This number belongs to another Mesita account.");
  expect(
    authMessage({ code: "sms_send_failed", message: "Error sending OTP. More information: https://www.twilio.com/docs/errors/30006" }),
  ).toBe("That's a landline. Use a mobile number.");
});

test("the per-number code limit names the server's minutes", () => {
  const refused = { status: 429, message: "Too many codes for this number. Try again in 42 minutes." };
  expect(authMessage(refused)).toBe("Too many codes for this number. Try again in 42 minutes.");
  expect(authMessage({ ...refused, message: "Too many codes for this number. Try again in 1 minute." })).toContain("in 1 minute.");
  expect(authMessage({ ...refused, message: "Too many codes for this number. Try again in an hour." })).toContain("in an hour");
  expect(authMessage({ status: 429, message: "Request rate limit reached" })).toBe("Too many attempts. Wait a few minutes and try again.");
});

describe("links", () => {
  const path = (address: string) => readLink(address, false);
  test.each([
    ["https://mesita.ai/", "/"],
    ["https://www.mesita.ai/home?view=social", "/?view=social"],
    ["mesita://me", "/me"],
    ["mesita:///search", "/search"],
    ["mesita://place/123", "/place/123"],
    ["mesita://reserve/pinto", "/reserve/pinto"],
    ["https://mesita.ai/reservations", "/reservations"],
    ["mesita://social/person", "/social/person"],
    ["https://mesita.ai/place/pinto/menu", "/place/pinto/menu"],
    ["/location", "/location"],
    ["https://mesita.ai/sign", "/sign-in"],
    ["https://mesita.ai/wallet/gift/abc?x=1", "/pay/gift/abc?x=1"],
    ["https://mesita.ai/g/abc", "/pay/gift/abc"],
    // Deep link gaps closed (MESITA-5400): each old or singular shape opens
    // mobile's own address for the same screen, never the browser bounce.
    ["https://mesita.ai/place/google/abc123", "/search?gid=abc123"],
    ["https://mesita.ai/reservation/9", "/reservations/9"],
    ["https://mesita.ai/reservation/9/reschedule", "/reservations/9/reschedule"],
    ["https://mesita.ai/pay/receipt/pay_1", "/pay/receipt?id=pay_1"],
    ["https://mesita.ai/pay/place/9", "/pay/code?placeId=9"],
    ["https://mesita.ai/pay/bill/bill_1", "/pay/code?billId=bill_1"],
    // The web's new addresses (MESITA-5438) open what their old twins opened.
    ["https://mesita.ai/wallet", "/pay"],
    ["https://mesita.ai/wallet?tab=prepay", "/pay?tab=prepay"],
    ["https://mesita.ai/wallet/pay?from=9&place=9", "/pay/code?placeId=9"],
    ["https://mesita.ai/wallet/pay", "/pay/code"],
    ["https://mesita.ai/wallet/bill/bill_1", "/pay/code?billId=bill_1"],
    ["https://mesita.ai/wallet/receipt/pay_1?checkout=s", "/pay/receipt?id=pay_1&checkout=s"],
    ["https://mesita.ai/reservations/upcoming", "/reservations"],
    ["https://mesita.ai/reservations/past", "/reservations"],
    ["https://mesita.ai/reservations/calendar", "/reservations"],
    ["https://mesita.ai/reservations/9", "/reservations/9"],
    ["https://mesita.ai/me/settings/integrations", "/me/integrations"],
    ["https://mesita.ai/me/tickets/visits", "/me/tickets"],
  ])("%s opens %s", (address, to) => {
    expect(path(address)).toEqual({ kind: "path", path: to });
  });
  test.each([
    ["https://mesita.ai/open?page=https://evil.test", "/open?page=https://evil.test"],
  ])("%s has no screen: it opens the web page", (address, page) => {
    expect(path(address)).toEqual({ kind: "path", path: `/open?page=${encodeURIComponent(page)}` });
  });
  test("an old /sign link keeps its return address, rewritten, and never another site", () => {
    expect(path("https://mesita.ai/sign?next=/place/pinto")).toEqual({ kind: "path", path: "/sign-in", remember: "/place/pinto" });
    expect(path("https://mesita.ai/sign?next=%2Fwallet%2Freceipt%2Fpay_1")).toEqual({
      kind: "path",
      path: "/sign-in",
      remember: "/pay/receipt?id=pay_1",
    });
    for (const next of ["//evil.test", "https://evil.test", "mesita://gate/update"]) {
      expect(path(`https://mesita.ai/sign?next=${encodeURIComponent(next)}`)).toEqual({ kind: "path", path: "/sign-in" });
    }
  });
  test("a captured id is encoded exactly once", () => {
    expect(path("https://mesita.ai/pay/receipt/pay%201")).toEqual({ kind: "path", path: "/pay/receipt?id=pay%201" });
    expect(path("https://mesita.ai/wallet/bill/a%2Fb")).toEqual({ kind: "path", path: "/pay/code?billId=a%2Fb" });
    expect(path("https://mesita.ai/g/t%C3%A9")).toEqual({ kind: "path", path: "/pay/gift/t%C3%A9" });
    expect(path("https://mesita.ai/g/a%3Fb")).toEqual({ kind: "path", path: "/pay/gift/a%3Fb" });
  });
  test("Stripe's return and another site are not the app's", () => {
    expect(path("mesita://stripe-redirect?payment_intent=pi_1")).toEqual({ kind: "ignore" });
    expect(path("https://evil.test/me")).toEqual({ kind: "ignore" });
  });
  // No web purchase from the phone (MESITA-5885): a page that sells opens
  // the native screen beside it, or nothing; never the in-app browser.
  test.each([
    ["https://mesita.ai/place/pinto/upgrade", "/place/pinto"],
    ["https://mesita.ai/place/pinto/upgrade?refill=cs_1", "/place/pinto"],
    ["https://mesita.ai/place/pinto/reserve?pro=1", "/reserve/pinto"],
    ["https://mesita.ai/place/pinto/reserve?pro=1&date=2026-12-24", "/reserve/pinto?date=2026-12-24"],
    ["https://mesita.ai/search/add?lat=25.6&lng=-100.3", "/place/add?lat=25.6&lng=-100.3"],
    ["https://mesita.ai/search/generate?gid=abc", "/search?gid=abc"],
    ["https://mesita.ai/me/plan?plan=cs_1", "/me/plan?plan=cs_1"],
  ])("%s, a page that sells, opens %s", (address, to) => {
    expect(path(address)).toEqual({ kind: "path", path: to });
  });
  test.each([
    "https://mesita.ai/search/add/done?place_create=row_1",
    "https://mesita.ai/search/add/done?place_create=row_1&cancel=1",
    "mesita://search/add/done",
    "https://mesita.ai/me/plan/checkout",
    "https://mesita.ai/place/pinto/upgrade/done",
  ])("%s sells on the web: the app ignores it", (address) => {
    expect(path(address)).toEqual({ kind: "ignore" });
  });
  test("an address that is none opens Home", () => {
    expect(path("::")).toEqual({ kind: "path", path: "/" });
  });
  test("a gate is forced only where the build allows it (development and simulator)", () => {
    expect(readLink("mesita://gate/update", true)).toEqual({ kind: "gate", gate: "update" });
    expect(readLink("mesita://gate/update", false)).toEqual({ kind: "path", path: "/" });
    expect(readLink("mesita://gate/starting", true)).toEqual({ kind: "path", path: "/" });
  });
});

describe("the remembered target", () => {
  let target: typeof import("./target");
  beforeEach(() => {
    jest.resetModules();
    target = jest.requireActual("./target");
  });
  test("keeps its params and is used once, when the gate is open and the guest is a member", () => {
    target.settleTarget(false);
    target.rememberTarget("/me?when=past");
    expect(target.takeTarget("open", false)).toBeNull();
    expect(target.takeTarget("onboarding", true)).toBeNull();
    expect(target.takeTarget("open", true)).toBe("/me?when=past");
    expect(target.takeTarget("open", true)).toBeNull();
  });
  test("a path outside the tree is refused", () => {
    target.settleTarget(false);
    for (const bad of ["/admin", "https://evil.test", "//evil.test", "/sign-in", "/me/../x"]) target.rememberTarget(bad);
    expect(target.takeTarget("open", true)).toBeNull();
  });
  test("a link opened on a slow start: kept for a visitor, left to the router for a member", () => {
    target.rememberTarget("/me");
    target.settleTarget(false);
    expect(target.takeTarget("open", true)).toBe("/me");
    jest.resetModules();
    target = jest.requireActual("./target");
    target.rememberTarget("/me");
    target.settleTarget(true);
    expect(target.takeTarget("open", true)).toBeNull();
  });
  test("a session adopted late still returns the guest to their link", () => {
    target.rememberTarget("/me");
    target.settleTarget(false);
    target.settleTarget(true);
    expect(target.takeTarget("open", true)).toBe("/me");
  });
});

describe("the route groups", () => {
  const APP = join(__dirname, "../../app");
  const names = (dir: string) =>
    readdirSync(dir)
      .filter((f) => !f.startsWith("_") && !f.startsWith("+"))
      .map((f) => (statSync(join(dir, f)).isDirectory() ? f : f.replace(/\.tsx$/, "")))
      .sort();
  test("every root route is in exactly one group", () => {
    expect(Object.values(ROUTE_GROUPS).flat().sort()).toEqual(names(APP));
  });
  test("every Me page but index is behind Me's guard", () => {
    expect([...ME_PAGES, "index"].sort()).toEqual(names(join(APP, "(tabs)/me")));
  });
  test("a path in the tree is one whatever its params", () => {
    expect(isAppPath("/me/?a=1#b")).toBe(true);
    expect(isAppPath("/me/x")).toBe(false);
  });
});
