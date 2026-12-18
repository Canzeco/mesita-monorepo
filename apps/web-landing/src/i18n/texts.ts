import { liveTexts, NO_TEXTS, placeTexts, type AppTexts } from "@mesita/place-profile/lib/app-texts";
import en from "./locales/en.json";
import esMX from "./locales/es-MX.json";

// THE BACKEND'S TEXTS ON THE GUEST WEB (MESITA-7422,
// docs/languages/backend-texts.md). The catalogs in this build are the
// fallback; `showTexts` writes what an admin changed into them, so useT(),
// say() and the place screen all read it. The server asks for them
// (./server-texts.ts) and hands the same ones to the browser, so both draw one
// page.

/** What an admin changed: this app's texts and the place screen's. */
export type GuestTexts = { web: AppTexts; place: AppTexts };
export const NO_GUEST_TEXTS: GuestTexts = { web: NO_TEXTS, place: NO_TEXTS };

export const webTexts = liveTexts({ en, "es-MX": esMX });

export function showTexts(texts: GuestTexts): void {
  webTexts.show(texts.web);
  placeTexts.show(texts.place);
}
