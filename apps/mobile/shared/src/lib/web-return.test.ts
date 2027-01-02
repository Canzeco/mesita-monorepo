// MESITA-6289: money. Stripe's way back into the app: the return page gets
// the app path it should open, the sheet hands the screen Stripe's ids, and
// while a sheet is open its own link is never routed a second time.
import * as WebBrowser from "expo-web-browser";

import { checkoutTakesLink, linkParams, linkPath, openCheckout, webReturnUrl } from "./web-return";

jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { scheme: "mesita" } } }));
jest.mock("expo-web-browser", () => ({ openAuthSessionAsync: jest.fn() }));
const openAuth = WebBrowser.openAuthSessionAsync as jest.Mock;

test("the return page is landing's, with the app path encoded", () => {
  expect(webReturnUrl("/place/p1/upgrade")).toBe("https://landing.mesita.ai/app/return?to=%2Fplace%2Fp1%2Fupgrade");
});

test("linkPath reads app links and paths, never web pages", () => {
  expect(linkPath("mesita://place/p1/upgrade?refill=cs_1")).toBe("/place/p1/upgrade");
  expect(linkPath("/place/p1/upgrade?refill=cs_1")).toBe("/place/p1/upgrade");
  expect(linkPath("https://mesita.ai/place/p1/upgrade")).toBeNull();
});

test("linkParams reads Stripe's ids", () => {
  expect(linkParams("mesita://place/add-done?place_create=row_1&cancel=1")).toEqual({ place_create: "row_1", cancel: "1" });
  expect(linkParams("mesita://place/p1/upgrade")).toEqual({});
});

test("the open sheet takes its own link, and only while it is open", async () => {
  let finish: (v: unknown) => void = () => undefined;
  openAuth.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  const ended = openCheckout("https://checkout.stripe.com/c/1", "/place/p1/upgrade");
  expect(openAuth).toHaveBeenCalledWith("https://checkout.stripe.com/c/1", "mesita://place/p1/upgrade");
  expect(checkoutTakesLink("mesita://place/p1/upgrade?refill=cs_1")).toBe(true);
  expect(checkoutTakesLink("mesita://place/p2")).toBe(false);
  finish({ type: "success", url: "mesita://place/p1/upgrade?refill=cs_1" });
  await expect(ended).resolves.toEqual({ kind: "returned", params: { refill: "cs_1" } });
  expect(checkoutTakesLink("mesita://place/p1/upgrade?refill=cs_1")).toBe(false);
});

test("a closed sheet is closed, not returned", async () => {
  openAuth.mockResolvedValue({ type: "cancel" });
  await expect(openCheckout("https://checkout.stripe.com/c/1", "/place/p1/upgrade")).resolves.toEqual({ kind: "closed" });
});
