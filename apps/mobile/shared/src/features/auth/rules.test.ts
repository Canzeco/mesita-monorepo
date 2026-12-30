import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import i18n from "@/lib/i18n/config";
import { readPlaceCode } from "@/lib/place-code";

import { consumerSchema } from "./api";
import { readLink } from "./links";
import { COUNTRIES, countryOf } from "./countries";
import { authMessage, gateOf, phoneOf, SIGNED_OUT, toE164, type Profile, type Session } from "./model";
import { BUSINESS_ROUTE_GROUPS, isAppPath, ME_PAGES, WALLET_ME_PAGES, WALLET_ROUTE_GROUPS, ROUTE_GROUPS } from "./routes";

const ANA: Profile = {
  id: "g1", firstName: "Ana", lastName: "López", sex: "female", birthYear: 1990, phone: null,
  phoneVerified: false, instagramHandle: null, instagramProvedAt: null, instagramFollowers: null, fullName: null, avatarUrl: null, socialLevel: null, socialLock: null, usePhoto: false, instagramPhotoState: null, locale: null,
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
  test.each(["firstName", "lastName", "sex", "birthYear"] as const)("a read profile with no %s is onboarding", (key) => {
    expect(gateOf(at({ guestId: "g1" }), { ...ANA, [key]: null })).toBe("onboarding");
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
    const all = at({ guestId: "g1", onboarded: false, updateRequired: true });
    expect(gateOf(all, undefined)).toBe("update");
    expect(gateOf({ ...all, updateRequired: false }, undefined)).toBe("onboarding");
  });
});

test("a profile keeps only what it can read", () => {
  expect(consumerSchema.parse({ id: "g1", first_name: "Ana", birth_year: "1990", new_field: {} })).toMatchObject({
    id: "g1", firstName: "Ana", birthYear: null, instagramHandle: null, instagramProvedAt: null, instagramFollowers: null, fullName: null, avatarUrl: null, socialLevel: null, socialLock: null, usePhoto: false, instagramPhotoState: null, locale: null,
  });
  expect(consumerSchema.safeParse({ first_name: "Ana" }).success).toBe(false);
});

test("a phone number is sent whole or not at all", () => {
  expect(COUNTRIES[0][0]).toBe("MX");
  expect(countryOf("MX")).toMatchObject({ dial: "52", name: "Mexico" });
  expect(toE164("+52 55 1234 5678")).toBe("+525512345678");
  expect(toE164("+1 (415) 555-0100")).toBe("+14155550100");
  for (const bad of ["55 1234 5678", "+52 55", "+52 1 55 1234 5678", "", "+", "+0012345678"]) expect(toE164(bad)).toBeNull();
  // The web's rule (MESITA-5987): Mexico's old 1 and 044/045 prefixes go, a short number is never texted.
  expect(phoneOf(countryOf("MX"), "1 55 1234 5678")).toEqual({ e164: "+525512345678" });
  expect(phoneOf(countryOf("MX"), "044 55 1234 5678")).toEqual({ e164: "+525512345678" });
  expect(phoneOf(countryOf("GB"), "07700 900123")).toEqual({ e164: "+447700900123" });
  expect(phoneOf(countryOf("MX"), "55 1234")).toEqual({ error: i18n.t("signIn.phone.tooShortDigits", { country: "Mexico", digits: 10 }) });
  expect(phoneOf(countryOf("MX"), "+52 55 1234 5678")).toEqual({ e164: "+525512345678" });
});

test("a wrong or expired code says so, and only a code refusal does", () => {
  const wrong = authMessage({ code: "otp_expired", message: "Token has expired or is invalid" });
  expect(wrong).toBe(i18n.t("signIn.otp.expired", { digits: 6 }));
  expect(authMessage({ message: "Invalid token" })).toBe(i18n.t("signIn.otp.wrongCode", { digits: 6 }));
  expect(authMessage({ status: 429 })).not.toBe(wrong);
  // A failed send or a switched-off sign-in never reads as a wrong code (MESITA-5987).
  expect(authMessage({ code: "sms_send_failed", message: "Error sending confirmation OTP to provider" })).toBe(
    i18n.t("signIn.otp.sendFailed"),
  );
  expect(authMessage({ code: "otp_disabled", message: "Signups not allowed for otp" })).not.toBe(wrong);
  expect(authMessage({ code: "phone_exists" })).toBe(i18n.t("signIn.otp.phoneExists"));
  expect(
    authMessage({ code: "sms_send_failed", message: "Error sending OTP. More information: https://www.twilio.com/docs/errors/30006" }),
  ).toBe(i18n.t("signIn.twilio.30006"));
});

test("the per-number code limit names the server's minutes", () => {
  const refused = { status: 429, message: "Too many codes for this number. Try again in 42 minutes." };
  expect(authMessage(refused)).toBe(i18n.t("signIn.tooManyCodes", { count: 42 }));
  expect(authMessage({ ...refused, message: "Too many codes for this number. Try again in 1 minute." })).toBe(i18n.t("signIn.tooManyCodes", { count: 1 }));
  expect(authMessage({ ...refused, message: "Too many codes for this number. Try again in an hour." })).toBe(i18n.t("signIn.tooManyCodesLater"));
  expect(authMessage({ status: 429, message: "Request rate limit reached" })).toBe(i18n.t("signIn.otp.tooManyAttempts"));
});

// Mesita Wallet adds a place from a QR with no further question, so only a
// place's own printed code may be one (MESITA-8063).
describe("a place's code", () => {
  const ID = "0b6f7d3a-8c1e-4f52-9a77-2d3c4b5a6978";
  test.each([`https://rewards.mesita.ai/${ID}`, `https://rewards.mesita.ai/${ID.toUpperCase()}/?src=qr`])("%s is the place", (code) => {
    expect(readPlaceCode(code)).toBe(ID);
  });
  test.each([
    ID,
    `http://rewards.mesita.ai/${ID}`,
    `https://rewards.mesita.ai.evil.com/${ID}`,
    `https://evil.com/https://rewards.mesita.ai/${ID}`,
    `https://user@rewards.mesita.ai/${ID}`,
    `https://rewards.mesita.ai/card/${ID}`,
    "https://rewards.mesita.ai/",
  ])("%s is not", (code) => {
    expect(readPlaceCode(code)).toBeNull();
  });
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
    ["mesita://guarantor/Jc0mYgQ5m3l9xw2Zr8uYHk7TqB1vNfE4sAoPdLiXbCw", "/me/guarantor?key=Jc0mYgQ5m3l9xw2Zr8uYHk7TqB1vNfE4sAoPdLiXbCw"],
    // Deep link gaps closed (MESITA-5400): each old or singular shape opens
    // mobile's own address for the same screen, never the browser bounce.
    ["https://mesita.ai/place/google/abc123", "/place/add-place?gid=abc123"],
    ["https://mesita.ai/reservation/9", "/reservations/9"],
    ["https://mesita.ai/reservation/9/reschedule", "/reservations/9/reschedule"],
    ["https://mesita.ai/pay/receipt/pay_1", "/tickets/receipt?id=pay_1"],
    ["https://mesita.ai/pay/place/9", "/pay/code?placeId=9"],
    ["https://mesita.ai/pay/bill/bill_1", "/pay/code?billId=bill_1"],
    // The web's new addresses (MESITA-5438) open what their old twins opened.
    ["https://mesita.ai/wallet", "/pay"],
    ["https://mesita.ai/wallet?tab=prepay", "/pay?tab=prepay"],
    ["https://mesita.ai/wallet/pay?from=9&place=9", "/pay/code?placeId=9"],
    ["https://mesita.ai/wallet/pay", "/pay/code"],
    ["https://mesita.ai/wallet/bill/bill_1", "/pay/code?billId=bill_1"],
    ["https://mesita.ai/wallet/receipt/pay_1?checkout=s", "/tickets/receipt?id=pay_1&checkout=s"],
    ["https://mesita.ai/reservations/upcoming", "/me/reservations"],
    ["https://mesita.ai/reservations/past", "/me/reservations"],
    ["https://mesita.ai/reservations/calendar", "/me/integrations"],
    ["https://mesita.ai/reservations/9", "/reservations/9"],
    ["https://mesita.ai/me/settings/integrations", "/me/integrations"],
    ["https://mesita.ai/me/tickets/visits", "/tickets?tab=visits"],
  ])("%s opens %s", (address, to) => {
    expect(path(address)).toEqual({ kind: "path", path: to });
  });
  // THE WEB'S OLD ADDRESSES (MESITA-6292): the
  // guest web is gone, so every old address lands on its native screen;
  // a wrong row is a dead end.
  const UUID = "0b8f6c1e-2f3a-4d5b-9c7e-1a2b3c4d5e6f";
  test.each([
    ["https://mesita.ai/pay/pick", "/pay/code"],
    ["https://mesita.ai/pay/tab/bill_1", "/pay/code?billId=bill_1"],
    ["https://mesita.ai/pay/join/tok", "/pay"],
    [`https://mesita.ai/pay/${UUID}`, `/pay/code?placeId=${UUID}`],
    [`https://mesita.ai/pay?payment=${UUID}`, `/tickets/receipt?id=${UUID}`],
    [`https://mesita.ai/pay?tab=${UUID}`, `/pay/code?billId=${UUID}`],
    [`https://mesita.ai/pay?place=${UUID}`, `/pay/code?placeId=${UUID}`],
    ["https://mesita.ai/pay/ticket/1", "/pay"],
    ["https://mesita.ai/pay/tickets/1", "/pay"],
    ["https://mesita.ai/pay/wallet", "/pay"],
    ["https://mesita.ai/pay/qr", "/pay"],
    ["https://mesita.ai/qr", "/pay"],
    [`https://mesita.ai/wallet/${UUID}`, `/wallet/place/${UUID}`],
    [`https://mesita.ai/wallet?place=${UUID}`, `/wallet/place/${UUID}`],
    ["https://mesita.ai/wallet?gift=abc_1", "/pay/gift/abc_1"],
    ["https://mesita.ai/wallet/buy", "/pay?tab=prepay"],
    ["https://mesita.ai/wallet/methods", "/pay/methods"],
    ["https://mesita.ai/wallet/cards/new", "/add-card"],
    ["https://mesita.ai/wallet/cards/card_1", "/pay/saved-card?id=card_1"],
    ["https://mesita.ai/wallet/balance/1", "/pay"],
    ["https://mesita.ai/wallet/gift", "/pay"],
    ["https://mesita.ai/wallet/redeem", "/pay"],
    ["https://mesita.ai/wallet/send", "/wallet/send"],
    ["https://mesita.ai/new-visit", "/pay"],
    ["https://mesita.ai/new-visit/wallet/buy", "/pay"],
    ["https://mesita.ai/credits", "/pay"],
    ["https://mesita.ai/inbox/credits", "/pay"],
    ["https://mesita.ai/inbox/anything", "/me/notifications"],
    ["https://mesita.ai/order", "/pay"],
    ["https://mesita.ai/rewards", "/pay"],
    ["https://mesita.ai/rewards/ticket/1", "/pay"],
    ["https://mesita.ai/ticket/1", "/pay"],
    ["https://mesita.ai/visit/1", "/pay"],
    ["https://mesita.ai/gift/code1", "/pay"],
    ["https://mesita.ai/place/pinto/offers/voucher_1000?from=home", "/place/pinto/offers?from=home&pick=voucher_1000"],
    ["https://mesita.ai/place/pinto?rewards=prepayment", "/place/pinto/offers?rewards=prepayment"],
    ["https://mesita.ai/place/pinto?rewards=special", "/place/pinto/offers?rewards=special"],
    ["https://mesita.ai/place/pinto/story", "/place/pinto/offers"],
    ["https://mesita.ai/place/open/gid_1", "/place/add-place?gid=gid_1"],
    ["https://mesita.ai/place/pinto/menu/2", "/place/pinto/menu?index=2"],
    ["https://mesita.ai/place/pinto/menu/drinks", "/place/pinto/menu"],
    ["https://mesita.ai/saved", "/me/saved"],
    ["https://mesita.ai/saved?tab=reservations", "/me/reservations"],
    ["https://mesita.ai/me/favorites", "/me/saved"],
    ["https://mesita.ai/saved/reservations", "/me/reservations"],
    ["https://mesita.ai/saved/reservation/9", "/reservations/9"],
    ["https://mesita.ai/saved/place/pinto", "/place/pinto"],
    ["https://mesita.ai/profile", "/me/profile"],
    ["https://mesita.ai/notifications", "/me/notifications"],
    ["https://mesita.ai/onboard", "/sign-in"],
    ["https://mesita.ai/subscribe", "/me"],
    ["https://mesita.ai/subscribe/pro", "/me"],
    ["https://mesita.ai/get-the-app", "/?lens=nearby"],
    ["https://mesita.ai/share", "/me"],
    ["https://mesita.ai/invite", "/me"],
    ["https://mesita.ai/explore", "/?lens=nearby"],
    ["https://mesita.ai/explore/map", "/?lens=nearby"],
    ["https://mesita.ai/explore/place/pinto", "/place/pinto"],
    ["https://mesita.ai/home/swipe", "/?lens=nearby"],
    ["https://mesita.ai/home/places", "/?lens=nearby"],
    ["https://mesita.ai/home/places?row=all", "/?lens=popular"],
    ["https://mesita.ai/home/social", "/?lens=social"],
    ["https://mesita.ai/discover", "/?lens=nearby"],
    ["https://mesita.ai/discover/feed", "/?lens=nearby"],
    ["https://mesita.ai/discover/social", "/?lens=social"],
    ["https://mesita.ai/discover/search", "/search"],
    ["https://mesita.ai/search/chat", "/ask"],
    ["https://mesita.ai/places", "/?lens=nearby"],
    ["https://mesita.ai/web", "/"],
    ["https://mesita.ai/web/me/profile", "/me/profile"],
    ["https://mesita.ai/mob/saved", "/me/saved"],
    ["https://mesita.ai/auth/post-signin?next=%2Fwallet", "/pay"],
    ["https://mesita.ai/auth/post-signin", "/"],
    ["https://mesita.ai/auth/clear-session?next=/place/pinto", "/place/pinto"],
    ["mesita://api/version", "/"],
    ["https://mesita.ai/me/reservations/past", "/me/reservations"],
    ["https://mesita.ai/me/reservations/calendar", "/me/integrations"],
    ["https://mesita.ai/me/integrations/calendar", "/me/integrations"],
    ["https://mesita.ai/me/tickets/visit/v1", "/tickets/visit?id=v1"],
    ["https://mesita.ai/me/tickets/gift/g1", "/tickets/gift?id=g1"],
    ["https://mesita.ai/me/tickets/credit/p1/e1", "/tickets/credit?placeId=p1&entry=e1"],
    ["https://mesita.ai/me/passport", "/me/profile"],
    ["https://mesita.ai/me/tickets/refunds", "/tickets"],
    ["https://mesita.ai/me/settings/refunds", "/tickets"],
    ["mesita://me/refunds", "/tickets"],
    ["mesita://open?page=https://evil.test", "/"],
    ["mesita://no/such/page", "/"],
    ["/no/such/page", "/"],
  ])("%s opens %s", (address, to) => {
    expect(path(address)).toEqual({ kind: "path", path: to });
  });
  test("an old /sign link keeps its return address, rewritten, and never another site", () => {
    expect(path("https://mesita.ai/sign?next=/place/pinto")).toEqual({ kind: "path", path: "/sign-in", remember: "/place/pinto" });
    expect(path("https://mesita.ai/sign?next=%2Fwallet%2Freceipt%2Fpay_1")).toEqual({
      kind: "path",
      path: "/sign-in",
      remember: "/tickets/receipt?id=pay_1",
    });
    for (const next of ["//evil.test", "https://evil.test", "mesita://gate/update"]) {
      expect(path(`https://mesita.ai/sign?next=${encodeURIComponent(next)}`)).toEqual({ kind: "path", path: "/sign-in" });
    }
  });
  test("a captured id is encoded exactly once", () => {
    expect(path("https://mesita.ai/pay/receipt/pay%201")).toEqual({ kind: "path", path: "/tickets/receipt?id=pay%201" });
    expect(path("https://mesita.ai/wallet/bill/a%2Fb")).toEqual({ kind: "path", path: "/pay/code?billId=a%2Fb" });
    expect(path("https://mesita.ai/g/t%C3%A9")).toEqual({ kind: "path", path: "/pay/gift/t%C3%A9" });
    expect(path("https://mesita.ai/g/a%3Fb")).toEqual({ kind: "path", path: "/pay/gift/a%3Fb" });
  });
  // A Referrals link (MESITA-6283) opens Add a place with the code as stored.
  test("a Referrals link opens Add a place with its code", () => {
    expect(path("https://mesita.ai/r/BCDFGH23")).toEqual({ kind: "path", path: "/place/add?code=BCDFGH23" });
    expect(path("mesita://r/bcdf-gh23")).toEqual({ kind: "path", path: "/place/add?code=BCDFGH23" });
    expect(path("https://mesita.ai/r/a%26b%3Dc")).toEqual({ kind: "path", path: "/place/add" });
    expect(path("https://mesita.ai/r/stra%C3%9Fe")).toEqual({ kind: "path", path: "/place/add" });
  });
  test("Stripe's return and another site are not the app's", () => {
    expect(path("mesita://stripe-redirect?payment_intent=pi_1")).toEqual({ kind: "ignore" });
    expect(path("https://evil.test/me")).toEqual({ kind: "ignore" });
  });
  // The three purchases are the app's (MESITA-6289): a page that sells opens
  // its native screen, and a Stripe return keeps its parameters for it.
  test.each([
    ["https://mesita.ai/place/pinto/upgrade", "/place/pinto/upgrade"],
    ["https://mesita.ai/place/pinto/upgrade?refill=cs_1", "/place/pinto/upgrade?refill=cs_1"],
    ["mesita://place/pinto/upgrade?refill=cs_1", "/place/pinto/upgrade?refill=cs_1"],
    ["https://mesita.ai/place/pinto/reserve?pro=1&plan=cs_2", "/reserve/pinto?pro=1&plan=cs_2"],
    ["mesita://reserve/pinto?pro=1&plan=cs_2", "/reserve/pinto?pro=1&plan=cs_2"],
    ["https://mesita.ai/search/add?lat=25.6&lng=-100.3", "/place/add?lat=25.6&lng=-100.3"],
    ["https://mesita.ai/search/add/done?place_create=row_1&cancel=1", "/place/add-done?place_create=row_1&cancel=1"],
    ["mesita://place/add-done?place_create=row_1", "/place/add-done?place_create=row_1"],
    ["https://mesita.ai/search/generate?gid=abc", "/place/add-place?gid=abc"],
    ["https://mesita.ai/me/plan?plan=cs_1", "/me/plan?plan=cs_1"],
    ["mesita://me/plan?plan=cs_1", "/me/plan?plan=cs_1"],
  ])("%s opens %s", (address, to) => {
    expect(path(address)).toEqual({ kind: "path", path: to });
  });
  // APP LINKS (MESITA-6557): the three kinds an https://mesita.ai link opens
  // the app for (the site's association files, app.config.ts) each land on
  // their screen; a ticket and Referrals are Me's pages, members only, so a
  // guest who is not signed in is sent to sign-in and the ticket is kept for
  // after it. The server shows a ticket only to the guest who owns it.
  test.each([
    ["https://mesita.ai/place/pinto", "/place/pinto"],
    ["https://mesita.ai/place/pinto?s=abc", "/place/pinto?s=abc"],
    ["https://mesita.ai/me/tickets", "/tickets"],
    ["https://mesita.ai/me/tickets/visits/v1", "/tickets/visit?id=v1"],
    ["https://mesita.ai/me/tickets/gifts/g1", "/tickets/gift?id=g1"],
    ["https://mesita.ai/me/tickets/credits/p1/e1", "/tickets/credit?placeId=p1&entry=e1"],
    ["https://mesita.ai/me/partners", "/me/partners"],
    ["https://mesita.ai/me/referrals", "/me/partners"],
  ])("the app link %s opens %s", (address, to) => {
    expect(path(address)).toEqual({ kind: "path", path: to });
  });
  test("a ticket's app link needs the signed-in guest", () => {
    expect(ROUTE_GROUPS.member).toEqual(expect.arrayContaining(["pay", "tickets"]));
    expect(ROUTE_GROUPS.signedOut).toEqual(["sign-in"]);
    expect(ROUTE_GROUPS.member).toContain("(tabs)");
  });
  test.each([
    "https://mesita.ai/no/such/page",
    "https://www.mesita.ai/about",
    "https://mesita.ai/api/version",
    "https://mesita.ai/open?page=https://evil.test",
    "https://mesita.ai/me/unknown-page",
  ])("any other mesita.ai page, %s, opens in the browser, never a blank screen", (address) => {
    expect(path(address)).toEqual({ kind: "browser", url: new URL(address).href });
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
  // Each app's own route tree (docs/mobile-app/two-apps.md).
  const APP = join(__dirname, "../../../../consumer/src/app");
  const names = (dir: string) =>
    readdirSync(dir)
      .filter((f) => !f.startsWith("_") && !f.startsWith("+"))
      .map((f) => (statSync(join(dir, f)).isDirectory() ? f : f.replace(/\.tsx$/, "")))
      .sort();
  test("every root route is in exactly one group", () => {
    expect(Object.values(ROUTE_GROUPS).flat().sort()).toEqual(names(APP));
  });
  test("every root route of Mesita Business is in exactly one group", () => {
    expect(Object.values(BUSINESS_ROUTE_GROUPS).flat().sort()).toEqual(names(join(__dirname, "../../../../business/src/app")));
  });
  test("every root route of Mesita Wallet is in exactly one group, and every Me page behind its guard", () => {
    const wallet = join(__dirname, "../../../../wallet/src/app");
    expect(Object.values(WALLET_ROUTE_GROUPS).flat().sort()).toEqual(names(wallet));
    expect([...WALLET_ME_PAGES, "index"].sort()).toEqual(names(join(wallet, "(tabs)/me")));
  });
  test("every Me page but index is behind Me's guard", () => {
    expect([...ME_PAGES, "index"].sort()).toEqual(names(join(APP, "(tabs)/me")));
  });
  test("a path in the tree is one whatever its params", () => {
    expect(isAppPath("/me/?a=1#b")).toBe(true);
    expect(isAppPath("/me/x")).toBe(false);
  });
});
