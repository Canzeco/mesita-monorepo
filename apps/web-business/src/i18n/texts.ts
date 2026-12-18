import { liveTexts, NO_TEXTS, placeTexts, type AppTexts } from "@mesita/place-profile/lib/app-texts";
import { CONSOLE_CATALOGS } from "./catalogs";

// THE BACKEND'S TEXTS ON THE CONSOLE (MESITA-7424,
// docs/languages/backend-texts.md). The catalogs in this build are the
// fallback; `showTexts` writes what an admin changed into them, so every
// i18next instance (./config.ts), EN_T and the place screen's preview read it.
// The server asks for them (./server-texts.ts) and hands the same ones to the
// browser, so both draw one page.

/** What an admin changed: the console's texts and the place screen's. */
export type ConsoleTexts = { business: AppTexts; place: AppTexts };
export const NO_CONSOLE_TEXTS: ConsoleTexts = { business: NO_TEXTS, place: NO_TEXTS };

export const businessTexts = liveTexts(CONSOLE_CATALOGS);

export function showTexts(texts: ConsoleTexts): void {
  businessTexts.show(texts.business);
  placeTexts.show(texts.place);
}
