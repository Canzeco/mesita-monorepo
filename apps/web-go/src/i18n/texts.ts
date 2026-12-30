import { liveTexts } from "@mesita/place-profile/lib/app-texts";
import { GO_CATALOGS } from "./config";

// What an admin changed in Admin › Translation › Go, written into this build's
// catalogs, so every reader of them says the new words (docs/languages/backend-texts.md).
// The server asks for them (./server-texts.ts) and hands the same ones to the
// browser, so both draw one page.
export const goTexts = liveTexts(GO_CATALOGS);
