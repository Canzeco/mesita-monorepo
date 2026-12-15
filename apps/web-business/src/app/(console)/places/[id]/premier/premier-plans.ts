// The Premier page's plan words (MESITA-6297): the level names, the refusals
// the owner reads, and a pack's button and period. Shared by PremierPanel,
// PlanTiers and SubscriptionCard.

import type { PremierPack } from "@/lib/api/premier";
import type { useT } from "@/i18n/useT";
import { day } from "@/lib/format";

/** The level's name, index = Premier level. A product name: English always. */
export const LEVEL_NAME = ["No Premier", "Premier", "Max"] as const;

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
  "below_minimum",
]);

export type T = ReturnType<typeof useT>;

/** The visibility a level gives, in the guest Upgrade's words (MESITA-3910). */
export function visibility(t: T, level: 0 | 1 | 2): string {
  return t(`premier.visibility${level}`);
}

/** The button's words (English) and the plan's period, from the server's
 *  kind: a new plan reads "per year" (or its days), an upgrade "the
 *  difference" with the same end date, a renewal its new end date. */
export function packLabel(t: T, p: PremierPack, lng?: string): { action: string; period: string; until: string | null } {
  const name = LEVEL_NAME[p.tier];
  const until = p.ends_at ? day(p.ends_at, undefined, lng) : null;
  switch (p.kind) {
    case "upgrade":
      return { action: `Upgrade to ${name}`, period: t("premier.periodUpgrade"), until };
    case "renew":
      return { action: `Renew ${name}`, period: t("premier.periodRenew"), until };
    default:
      return {
        action: `Buy ${name}`,
        period: p.days >= 365 && p.days <= 366 ? t("premier.perYear") : t("premier.forDays", { count: p.days }),
        until,
      };
  }
}
