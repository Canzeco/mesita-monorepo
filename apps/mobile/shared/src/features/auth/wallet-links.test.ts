// MESITA-8079: auth. What a link opens in Mesita Wallet. Mesita Wallet shows a guest
// their own places and names no other app, so a link from outside opens Add
// this card, a gift's claim, one of Mesita Wallet's own pages, or the Wallet: never a
// browser, a place's page or a page Mesita Wallet has no screen for.
import { readLink } from "./links";

jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { scheme: "mesita-wallet", extra: { app: "wallet" } } } }));

const PLACE = "0b7c2f4e-1d3a-4c5b-8e9f-a1b2c3d4e5f6";
const wallet = { kind: "path", path: "/" };

test("a restaurant's printed QR opens Add this card, and adds nothing by itself", () => {
  expect(readLink(`https://mesita.ai/w/${PLACE}`, false)).toEqual({ kind: "path", path: `/place/${PLACE}/add` });
  expect(readLink(`mesita-wallet://place/${PLACE}/add`, false)).toEqual({ kind: "path", path: `/place/${PLACE}/add` });
  expect(readLink(`https://rewards.mesita.ai/${PLACE}`, false)).toEqual({ kind: "path", path: `/place/${PLACE}/add` });
  expect(readLink(`https://rewards.mesita.ai/${PLACE.toUpperCase()}/?utm=qr`, false)).toEqual({ kind: "path", path: `/place/${PLACE}/add` });
});

test("a gift link opens its claim", () => {
  expect(readLink("https://mesita.ai/g/tok_1", false)).toEqual({ kind: "path", path: "/pay/gift/tok_1" });
  expect(readLink("mesita-wallet://wallet/gift/tok_1", false)).toEqual({ kind: "path", path: "/pay/gift/tok_1" });
});

test("one of Mesita Wallet's own pages opens itself, with what the link carried", () => {
  expect(readLink(`mesita-wallet://wallet/place/${PLACE}/buy?refill=cs_1`, false)).toEqual({ kind: "path", path: `/wallet/place/${PLACE}/buy?refill=cs_1` });
  expect(readLink("/me/reservations?tab=past", false)).toEqual({ kind: "path", path: "/me/reservations?tab=past" });
});

test.each([
  `https://mesita.ai/place/${PLACE}`,
  `mesita-wallet://place/${PLACE}`,
  "https://mesita.ai/search",
  "mesita-wallet://pay/bid",
  "https://mesita.ai/business/places",
  "not a link",
])("%s is not Mesita Wallet's: the Wallet, never a browser", (address) => {
  expect(readLink(address, false)).toEqual(wallet);
});

test.each(["https://business.mesita.ai/places", "https://example.com/place/1", `https://rewards.mesita.ai/sign-in`])("%s, another site's page, is dropped", (address) => {
  expect(readLink(address, false)).toEqual({ kind: "ignore" });
});

test("Stripe's and Google's returns stay with the sheet that waits for them", () => {
  expect(readLink("mesita-wallet://stripe-redirect?x=1", false)).toEqual({ kind: "ignore" });
  expect(readLink("mesita-wallet://auth/callback?code=1", false)).toEqual({ kind: "ignore" });
});

test("a forced gate exists only where the build allows it", () => {
  expect(readLink("mesita-wallet://gate/update", true)).toEqual({ kind: "gate", gate: "update" });
  expect(readLink("mesita-wallet://gate/update", false)).toEqual(wallet);
});
