// The Premier page's plan words (MESITA-6297): the level names and the
// refusals the owner reads. Shared by PremierPanel, PlanTiers and
// SubscriptionAction.

import { word } from "@/i18n/word";

/** The level's name, by Premier level. */
export const levelName = (n: 0 | 1 | 2) => word(n === 0 ? "premier.label.noPremier" : n === 1 ? "premier.label.premier" : "premier.label.max");

export const levelOf = (n: number) => (n === 1 || n === 2 ? n : 0);

/** The refusals the owner reads in words (premier.refused.<code>). A code
 *  missing here hides the plan (downgrade: Pro can't replace a running Max;
 *  owner_only: the editor line says it once). */
export const REFUSED = new Set([
  "archived",
  "unlisted",
  "paid_higher",
  "cap_reached",
  "upgrade_needed",
  "no_pro",
  "in_progress",
  "stripe_unavailable",
  "not_available",
  "owner_only",
  "subscribed",
]);
