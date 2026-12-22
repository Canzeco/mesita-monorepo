import type { OwnedPlace } from "@/lib/api/my-places";
import { money } from "@/lib/monitor-format";

/** What a Closing place still waits on, in one line (MESITA-7658): what its
 *  guests hold, then its Commerce account. An open account must end first:
 *  where, once ending is open in the app (`canEnd`, the `commerce_terminate`
 *  switch), and through support until then (MESITA-7699). */
export function closingLine(t: (key: string, values?: Record<string, unknown>) => string, closing: NonNullable<OwnedPlace["closing"]>, canEnd: boolean): string {
  const holds = closing.owed_cents > 0 && closing.currency ? t("owner.closingOwes", { amount: money(closing.owed_cents, closing.currency) }) : closing.commerce ? "" : t("owner.closingReady");
  const account = closing.commerce ? t(closing.commerce !== "open" ? "owner.closingDebt" : canEnd ? "owner.closingCommerce" : "owner.closingCommerceSupport") : "";
  return [holds, account].filter(Boolean).join(" ");
}
