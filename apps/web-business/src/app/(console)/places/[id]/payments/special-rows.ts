// The Special rows of Commerce › Sell (MESITA-7726): one per Special voucher
// the server sent (business-payments-get's `special.offers`), while the place
// has a Mesita Capital purchase or live Mesita Capital. No switch: a pill with how
// many are left, and how one sale divides, in words. Every amount and the
// count are the server's; nothing here adds, divides or applies a rate.
// With the Special gate off the server sends no `special`, and this is [].
import type { TFunction } from "i18next";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { type SpecialPayments, specialRowStatus } from "@/lib/special";
import type { SwitchRow } from "./SwitchesTable";

export function specialSwitchRows(special: SpecialPayments | null, currency: string, t: TFunction): SwitchRow[] {
  if (!special || (special.advance === "none" && !special.lines.some((l) => l.state === "live"))) return [];
  return special.offers.map((o): SwitchRow => {
    const status = specialRowStatus(special.advance, special.stopped, o.left_count);
    const label =
      status.pill === "left"
        ? status.count === null ? t("offers.specialSelling") : t("offers.specialLeft", { count: status.count })
        : t(status.pill === "sold_out" ? "offers.specialSoldOut" : status.pill === "paused" ? "offers.paused" : "offers.specialNone");
    return {
      key: o.voucher,
      kind: "voucher",
      name: t(o.voucher === "special_small" ? "commerce.label.voucherSpecialSmall" : "commerce.label.voucherSpecialBig"),
      bonus: null,
      // With no Mesita Capital purchase, Mesita has paid nothing yet: the row never says it has.
      explanation: t(special.advance === "none" ? "offers.specialExplainNoAdvance" : "offers.specialExplain", {
        pays: moneyLabel(o.price_cents, currency),
        gets: moneyLabel(o.credit_cents, currency),
        yours: moneyLabel(o.your_share_cents, currency),
        mesita: moneyLabel(o.mesita_share_cents, currency),
      }),
      note: t(status.why),
      status: { label, tone: status.pill === "left" ? "stock" : status.pill === "paused" ? "paused" : "stopped" },
      noFee: true,
      feeBps: null,
      on: status.pill === "left",
      locked: true,
    };
  });
}
