// MESITA-8079: auth. What a link opens in Mesita Mini. Mini shows a guest
// their own places and names no other app, so a link from outside opens Add
// this card, a gift's claim, one of Mini's own pages, or the Wallet: never a
// browser, a place's page or a page Mini has no screen for.
import { readLink } from "./links";

jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { scheme: "mesita-mini", extra: { app: "mini" } } } }));

const PLACE = "0b7c2f4e-1d3a-4c5b-8e9f-a1b2c3d4e5f6";
const wallet = { kind: "path", path: "/" };

test("a restaurant's printed QR opens Add this card, and adds nothing by itself", () => {
  expect(readLink(`https://rewards.mesita.ai/${PLACE}`, false)).toEqual({ kind: "path", path: `/place/${PLACE}/add` });
  expect(readLink(`https://rewards.mesita.ai/${PLACE.toUpperCase()}/?utm=qr`, false)).toEqual({ kind: "path", path: `/place/${PLACE}/add` });
});

test("a gift link opens its claim", () => {
  expect(readLink("https://mesita.ai/g/tok_1", false)).toEqual({ kind: "path", path: "/pay/gift/tok_1" });
  expect(readLink("mesita-mini://wallet/gift/tok_1", false)).toEqual({ kind: "path", path: "/pay/gift/tok_1" });
});

test("one of Mini's own pages opens itself, with what the link carried", () => {
  expect(readLink(`mesita-mini://wallet/place/${PLACE}/buy?refill=cs_1`, false)).toEqual({ kind: "path", path: `/wallet/place/${PLACE}/buy?refill=cs_1` });
  expect(readLink("/me/reservations?tab=past", false)).toEqual({ kind: "path", path: "/me/reservations?tab=past" });
});

test.each([
  `https://mesita.ai/place/${PLACE}`,
  `mesita-mini://place/${PLACE}`,
  "https://mesita.ai/search",
  "mesita-mini://pay/bid",
  "mesita-mini://me/partners",
  "https://mesita.ai/r/ABC123",
  "https://mesita.ai/business/places",
  "not a link",
])("%s is not Mini's: the Wallet, never a browser", (address) => {
  expect(readLink(address, false)).toEqual(wallet);
});

test.each(["https://business.mesita.ai/places", "https://example.com/place/1", `https://rewards.mesita.ai/sign-in`])("%s, another site's page, is dropped", (address) => {
  expect(readLink(address, false)).toEqual({ kind: "ignore" });
});

test("Stripe's and Google's returns stay with the sheet that waits for them", () => {
  expect(readLink("mesita-mini://stripe-redirect?x=1", false)).toEqual({ kind: "ignore" });
  expect(readLink("mesita-mini://auth/callback?code=1", false)).toEqual({ kind: "ignore" });
});

test("a forced gate exists only where the build allows it", () => {
  expect(readLink("mesita-mini://gate/update", true)).toEqual({ kind: "gate", gate: "update" });
  expect(readLink("mesita-mini://gate/update", false)).toEqual(wallet);
});
