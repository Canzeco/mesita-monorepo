// Commerce at a place whose last account ended (MESITA-7124): what the
// restaurant owes and the one way to pay it (MESITA-7128), then its payment
// on the way, then settled. Nothing else is on the page, because nothing
// sells, signs or connects until Mesita opens its next account.

import { moneyLabel } from "@mesita/place-profile/lib/money";
import { Card, CARD_TITLE_CLASS } from "@/components/shell/Page";
import { getConsoleLanguage, getServerT } from "@/i18n/server";
import type { PlaceCommerce } from "@/lib/commerce-account";
import { day } from "@/lib/format";
import { PayDebt } from "./PayDebt";

export async function CommerceEnded({ placeId, account, timezone }: { placeId: string; account: PlaceCommerce; timezone: string }) {
  const [t, { language }] = await Promise.all([getServerT(), getConsoleLanguage()]);
  const { debt } = account;
  const payment = debt?.payment ?? null;
  const amount = moneyLabel(account.owed_cents, account.currency);
  const owes = account.status === "payment_due" || account.status === "in_collection";
  const sentBack = payment?.status === "refunded" || payment?.status === "disputed";
  // Stripe's day is a UTC day; read in the place's time it would be the one before.
  const arrives = payment?.available_on ? day(payment.available_on, "UTC", language) : null;
  const note = debt?.blocked === "payment_in_review" ? t("commerce.review") : debt?.blocked ? t("commerce.ask") : sentBack ? t("commerce.returned") : null;
  return (
    <Card className="flex flex-col gap-4" data-commerce-ended={account.status}>
      <div>
        <h2 className={CARD_TITLE_CLASS}>{t("commerce.endedTitle")}</h2>
        {account.terminated_at ? <p className="text-muted-foreground mt-1 text-ds-subhead">{t("commerce.endedOn", { date: day(account.terminated_at, timezone, language) })}</p> : null}
      </div>
      {owes ? (
        <>
          <div>
            <p className="text-ds-body font-semibold tabular-nums">{t("commerce.owes", { amount })}</p>
            {account.guests > 0 ? <p className="text-muted-foreground mt-1 text-ds-subhead">{t("commerce.owesTo", { count: account.guests })}</p> : null}
            {note ? <p className="mt-1 text-ds-subhead">{note}</p> : null}
            {account.status === "in_collection" && account.can_pay && debt?.quote ? <p className="mt-1 text-ds-subhead">{t("commerce.collection")}</p> : null}
          </div>
          {account.can_pay && debt?.quote ? (
            <PayDebt placeId={placeId} accountId={account.commerce_account_id} currency={account.currency} quote={debt.quote} />
          ) : null}
        </>
      ) : account.status === "clearing" ? (
        <div>
          <p className="text-ds-body font-semibold tabular-nums">{t("commerce.clearing", { amount: payment ? moneyLabel(payment.total_cents, account.currency) : amount })}</p>
          {arrives ? <p className="text-muted-foreground mt-1 text-ds-subhead">{t("commerce.arrives", { date: arrives })}</p> : null}
        </div>
      ) : (
        <div>
          <p className="text-ds-body font-semibold">{t("commerce.settled")}</p>
          <p className="text-muted-foreground mt-1 text-ds-subhead">
            {payment?.paid_at ? `${t("commerce.paidOn", { date: day(payment.paid_at, timezone, language) })} ` : null}
            {t("commerce.reopen")}
          </p>
        </div>
      )}
    </Card>
  );
}
