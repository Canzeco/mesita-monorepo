import { afterEach, expect, it, vi } from "vitest";

import { placeProfileWord } from "../i18n/catalog";
import { liveTexts, NO_TEXTS, placeTexts, textsKeeper } from "./app-texts";

// A wrong text here is a blank, a raw key or a raw slot on every screen, and no
// build sees it: the texts come at run time (MESITA-7422).

const catalogs = () => ({
  en: { pay: { title: "Pay", at: "Pay at {{place}}" }, n_one: "{{count}} place", n_other: "{{count}} places" },
  "es-MX": { pay: { title: "Paga", at: "Paga en {{place}}" }, n_other: "{{count}} lugares" },
});

afterEach(() => placeTexts.show(NO_TEXTS));

it("takes a changed text and nothing else", () => {
  const texts = liveTexts(catalogs());
  const served = {
    en: { "pay.title": "Pay now", "pay.at": "Pay at {{place}}", gone: "x" },
    "es-MX": { "pay.title": " ", "pay.at": "Paga en {{lugar}}", n_many: "{{count}} de lugares" },
  };
  expect(texts.changed(served)).toEqual({ en: { "pay.title": "Pay now" }, "es-MX": { n_many: "{{count}} de lugares" } });
  expect(texts.changed(null)).toEqual(NO_TEXTS);
  expect(texts.changed({ en: "x", "es-MX": { "pay.title": 3 } })).toEqual(NO_TEXTS);
});

it("shows a change, and the app's own sentence again once it is undone", () => {
  const shown = catalogs();
  const texts = liveTexts(shown);
  texts.show({ en: { "pay.title": "Pay now" }, "es-MX": {} });
  expect(shown.en.pay.title).toBe("Pay now");
  expect(texts.changed({ en: { "pay.title": "Pay" } })).toEqual(NO_TEXTS);
  texts.show(NO_TEXTS);
  expect(shown).toEqual(catalogs());
});

it("the place screen says the changed text", () => {
  placeTexts.show(placeTexts.changed({ en: { loadingPlace: "One moment" } }));
  expect(placeProfileWord("en", "loadingPlace")).toBe("One moment");
  placeTexts.show(NO_TEXTS);
  expect(placeProfileWord("en", "loadingPlace")).toBe("Loading place");
});

it("keeps the last answer when the backend fails, and asks again later", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  let time = 0;
  const load = vi.fn<() => Promise<string>>();
  const texts = textsKeeper(load, "own", () => time);
  load.mockRejectedValueOnce(new Error("down"));
  expect(await texts()).toBe("own");
  expect(await texts()).toBe("own");
  expect(load).toHaveBeenCalledTimes(1);
  time = 6_000;
  load.mockResolvedValueOnce("served");
  expect(await Promise.all([texts(), texts()])).toEqual(["served", "served"]);
  expect(load).toHaveBeenCalledTimes(2);
  time = 60_000;
  load.mockRejectedValueOnce(new Error("down"));
  expect(await texts()).toBe("served");
});
