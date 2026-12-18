import { expect, it } from "vitest";
import { createConsoleI18n } from "./config";
import { EN_T } from "./english";
import { businessTexts, NO_CONSOLE_TEXTS, showTexts } from "./texts";

// The seam a build cannot see (MESITA-7424): an i18next instance made before a
// backend text arrives must read it too, or the page keeps the old words.
it("instances made before and after both say the changed text", () => {
  const own = EN_T("account.about");
  showTexts({ ...NO_CONSOLE_TEXTS, business: businessTexts.changed({ en: { "account.about": "Your Google account." } }) });
  expect(EN_T("account.about")).toBe("Your Google account.");
  expect(createConsoleI18n("en").t("account.about")).toBe("Your Google account.");
  showTexts(NO_CONSOLE_TEXTS);
  expect(EN_T("account.about")).toBe(own);
});
