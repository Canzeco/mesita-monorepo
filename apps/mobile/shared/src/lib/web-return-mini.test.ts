// MESITA-8079: money. Stripe's way back into Mesita Mini. A purchase made in
// Mini returns to Mini: the return page is told `app=mini`, so it opens
// mesita-mini:// and not Mesita, and the checkout sheet waits on Mini's own
// link. A return sent to the wrong app would leave a paid purchase unread.
import * as WebBrowser from "expo-web-browser";

import { checkoutTakesLink, openCheckout, webReturnUrl } from "./web-return";

jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { scheme: "mesita-mini" } } }));
jest.mock("expo-web-browser", () => ({ openAuthSessionAsync: jest.fn() }));
const openAuth = WebBrowser.openAuthSessionAsync as jest.Mock;

test("the return page is told the app is Mini", () => {
  expect(webReturnUrl("/wallet/place/p1/buy")).toBe("https://landing.mesita.ai/app/return?to=%2Fwallet%2Fplace%2Fp1%2Fbuy&app=mini");
});

test("the checkout sheet waits on Mini's own link, and reads Stripe's ids from it", async () => {
  let finish: (v: unknown) => void = () => undefined;
  openAuth.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  const ended = openCheckout("https://checkout.stripe.com/c/1", "/wallet/place/p1/buy");
  expect(openAuth).toHaveBeenCalledWith("https://checkout.stripe.com/c/1", "mesita-mini://wallet/place/p1/buy");
  expect(checkoutTakesLink("mesita-mini://wallet/place/p1/buy?refill=cs_1")).toBe(true);
  finish({ type: "success", url: "mesita-mini://wallet/place/p1/buy?refill=cs_1" });
  await expect(ended).resolves.toEqual({ kind: "returned", params: { refill: "cs_1" } });
  expect(checkoutTakesLink("mesita-mini://wallet/place/p1/buy?refill=cs_1")).toBe(false);
});
