// Commerce at a place whose last account ended (MESITA-7124): what the
// restaurant owes, and nothing else on the page, because nothing sells, signs
// or connects until Mesita opens its next account.

import { moneyLabel } from "@mesita/place-profile/lib/money";
import { Card, CARD_TITLE_CLASS } from "@/components/shell/Page";
import { getConsoleLanguage, getServerT } from "@/i18n/server";
import type { CommerceAccount } from "@/lib/api/commerce";
import { day } from "@/lib/format";

export async function CommerceEnded({ account, timezone }: { account: CommerceAccount; timezone: string }) {
  const [t, { language }] = await Promise.all([getServerT(), getConsoleLanguage()]);
  const amount = moneyLabel(account.owed_cents, account.currency);
  const owes = account.status === "payment_due" || account.status === "in_collection";
  return (
    <Card className="flex flex-col gap-3" data-commerce-ended={account.status}>
      <div>
        <h2 className={CARD_TITLE_CLASS}>{t("commerce.endedTitle")}</h2>
        {account.terminated_at ? <p className="text-muted-foreground mt-1 text-sm">{t("commerce.endedOn", { date: day(account.terminated_at, timezone, language) })}</p> : null}
      </div>
      {owes ? (
        <div>
          <p className="text-lg font-semibold tabular-nums">{t("commerce.owes", { amount })}</p>
          {account.guests > 0 ? <p className="text-muted-foreground mt-1 text-sm">{t("commerce.owesTo", { count: account.guests })}</p> : null}
          {/* MESITA-7128: the Pay button goes here. */}
        </div>
      ) : (
        <>
          <p className="text-sm">{account.status === "clearing" ? t("commerce.clearing", { amount }) : t("commerce.settled")}</p>
          {account.status === "settled" ? <p className="text-muted-foreground text-sm">{t("commerce.reopen")}</p> : null}
        </>
      )}
    </Card>
  );
}
