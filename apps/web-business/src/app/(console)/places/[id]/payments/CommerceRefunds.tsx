// Each guest's refund at a place whose Merchant account ended (MESITA-8053):
// the amount and where it stands. There is no button: the place pays Mesita
// once, in the card above, and Mesita pays each guest.

import { moneyLabel } from "@mesita/place-profile/lib/money";
import { Card, CARD_TITLE_CLASS } from "@/components/shell/Page";
import { getServerT } from "@/i18n/server";
import type { PlaceCommerce } from "@/lib/commerce-account";

export async function CommerceRefunds({ refunds }: { refunds: NonNullable<PlaceCommerce["refunds"]> }) {
  const t = await getServerT();
  return (
    <Card className="flex flex-col gap-4" data-commerce-refunds={refunds.rows.length}>
      <div>
        <h2 className={CARD_TITLE_CLASS}>{t("commerce.refundsTitle")}</h2>
        <p className="text-muted-foreground mt-1 text-ds-subhead">{t("commerce.refundsSub")}</p>
      </div>
      <ul className="divide-border flex flex-col divide-y">
        {refunds.rows.map((r) => (
          <li key={r.id} className="flex items-baseline justify-between gap-4 py-2">
            <div className="min-w-0">
              <p className="truncate text-ds-body">{r.guest ?? t("commerce.refundsGuest")}</p>
              <p className="text-muted-foreground text-ds-subhead">{t(`commerce.refund_${r.status}`)}</p>
            </div>
            <p className="shrink-0 text-ds-body font-semibold tabular-nums">{moneyLabel(r.amount_cents, r.currency)}</p>
          </li>
        ))}
      </ul>
      {refunds.more ? <p className="text-muted-foreground text-ds-subhead">{t("commerce.refundsMore", { count: refunds.rows.length })}</p> : null}
    </Card>
  );
}
