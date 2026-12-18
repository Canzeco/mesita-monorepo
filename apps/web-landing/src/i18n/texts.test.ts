import { afterEach, expect, it } from "vitest";
import i18n from "./config";
import { say } from "./say";
import { NO_GUEST_TEXTS, showTexts, webTexts } from "./texts";

// The seam a build cannot see (MESITA-7422): i18next must read the catalogs a
// backend text was written into, or the page keeps the old words.
afterEach(() => showTexts(NO_GUEST_TEXTS));

it("a running i18next says the changed text", () => {
  const own = say("guest.title.gift", undefined, "es-MX");
  expect(i18n.isInitialized).toBe(true);
  showTexts({ ...NO_GUEST_TEXTS, web: webTexts.changed({ "es-MX": { "guest.title.gift": "Un regalo" } }) });
  expect(say("guest.title.gift", undefined, "es-MX")).toBe("Un regalo");
  showTexts(NO_GUEST_TEXTS);
  expect(say("guest.title.gift", undefined, "es-MX")).toBe(own);
});
