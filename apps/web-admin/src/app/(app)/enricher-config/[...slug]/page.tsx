import { permanentRedirect } from "next/navigation";

// Retired subpaths — config, triggers, calculator, playground, editing — land
// on Creation. /creation and /uprich (Updation) are the two real pages, and
// /enrichment and /updating redirect to Updation; each wins over this
// catch-all, so a bookmark to any of them stays on its own page.
//
// MUST stay the REQUIRED `[...slug]`, never `[[...slug]]`: the index is a real
// page now, and the optional form would collide with it.
export default async function CrenupLegacyRedirect() {
  permanentRedirect("/enricher-config/creation");
}
