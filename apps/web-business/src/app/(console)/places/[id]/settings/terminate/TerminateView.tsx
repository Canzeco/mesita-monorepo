// Ending the account, the page Settings › Place links to (MESITA-7230, MESITA-7751, Pato 2026-12-17: "in the case you want to
// terminate the commerce account, like the page to make all the refunds"): how
// ending it works, in the steps' own card, with what guests hold today, and
// the button. The button shows only when the server lets this person end the
// account (`can_terminate`: the flag on, the owner's seat, an account that
// signed); otherwise one line says why there is none. Once it ends, every
// Payments address draws CommerceEnded, where the place pays what it owes.

import { InfoIcon } from "@phosphor-icons/react/dist/ssr";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { PlainCard } from "@/components/place-manage/SettingsRows";
import { getServerT } from "@/i18n/server";
import type { PlacePayments } from "@/lib/api/payments";
import { terminateState } from "@/lib/commerce-account";
import { TerminateCommerce } from "./TerminateCommerce";

export async function TerminateView({ placeId, payments }: { placeId: string; payments: PlacePayments }) {
  const t = await getServerT();
  const held = payments.credit_limit?.outstanding_cents ?? 0;
  const amount = held > 0 ? moneyLabel(held, payments.credit_limit?.currency ?? payments.currency ?? "MXN") : null;
  const state = terminateState({ signed: payments.contract?.signed === true, held_cents: held, commerce: payments.commerce });
  const steps = [
    { title: t("commerce.label.everythingStops"), line: t("commerce.step1") },
    { title: t("commerce.label.youPayWhatGuestsHold"), line: amount ? t("commerce.step2Held", { amount }) : t("commerce.step2") },
    { title: t("commerce.label.mesitaRefundsYourGuests"), line: t("commerce.step3") },
  ];
  return (
    <PlainCard title={t("commerce.label.terminateYourCommerceAccount")}>
      <ol className="divide-hairline border-hairline divide-y border-t">
        {steps.map(({ title, line }, i) => (
          <li key={title} className="flex items-center gap-4 px-4 py-5 sm:px-6 sm:py-6">
            <span aria-hidden className="text-muted-foreground border-border grid size-10 shrink-0 place-items-center rounded-full border-2 text-ds-subhead font-bold">
              {i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-sans text-ds-body font-semibold">{title}</h3>
              <p className="text-muted-foreground mt-1 text-ds-subhead leading-normal">{line}</p>
            </div>
          </li>
        ))}
      </ol>
      <div className="border-hairline border-t px-4 py-4 sm:px-6">
        {state === "can" ? (
          <TerminateCommerce placeId={placeId} />
        ) : (
          <p className="text-muted-foreground flex items-start gap-2 text-ds-subhead" data-terminate-state={state}>
            <InfoIcon size={18} weight="bold" className="mt-px shrink-0" aria-hidden />
            <span>{t(`commerce.no_${state}`)}</span>
          </p>
        )}
      </div>
    </PlainCard>
  );
}
