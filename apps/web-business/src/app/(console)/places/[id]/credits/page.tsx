import Link from "next/link";
import { redirect } from "next/navigation";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { getPlacePayments } from "@/lib/business-api";
import { flagOn } from "@/lib/identity";
import { placeOnboarded } from "@/lib/onboarding";
import { getManagePlace, stripeViewAfterRefresh } from "@/lib/place-view";
import { onboardGateHref, placeTabHref } from "@/lib/routes";
import { ShellOnboarded } from "@/lib/shell-place";
import { cn } from "@/lib/utils";
import { getServerT } from "@/i18n/server";
import { Card } from "@/components/shell/Page";
import { ACTION, QUIET } from "../payments/rows";
import { CreditsPanel } from "./CreditsPanel";

export const dynamic = "force-dynamic";
export const metadata = { title: "Credit" };

// The Credit page (MESITA-5460, Pato 2026-12-02: "separate offers and credit"):
// the Credits Agreement and the credit lines, out of Offers. The old ledger
// page of this name went in MESITA-4555; its address was a redirect since.
// Same read as Offers (business-payments-get): the limit, the lines and
// the request catalog move with the offers.
// THE GATE (MESITA-5683), only while `genesis_onboard` is on: as on Offers, a
// place that is not onboarded yet is sent to Onboard, from the layout's
// request-cached read (`getManagePlace`), asked once more after the Stripe
// refresh only when the two disagree. Off, this page reads as before for the
// gate.
// MESITA-5737: the layout's same read carries Mesita's unread decision on a
// request (`creditDecision`); it is shown on top and marked read.
// MESITA-5802 (design pass): a failed read is the destructive card Offers
// uses, with one way back.
export default async function CreditPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, gate, t] = await Promise.all([params, flagOn("genesis_onboard"), getServerT()]);
  // getManagePlace is request-cached: the layout already asked it.
  const [manage, payments] = await Promise.all([getManagePlace(id), getPlacePayments(id)]);
  const view = gate && manage ? await stripeViewAfterRefresh(id, manage, payments.ok && payments.data.account.charges_enabled) : null;
  const onboarded = view ? placeOnboarded(view.onboarding) : null;
  if (onboarded === false) redirect(onboardGateHref(id, "onboard"));
  return (
    <div className="flex flex-col gap-4 pb-8">
      {onboarded !== null ? <ShellOnboarded id={id} onboarded={onboarded} /> : null}
      {payments.ok ? (
        <CreditsPanel placeId={id} initial={payments.data} decision={manage?.creditDecision ?? null} />
      ) : (
        <Card className="border-destructive/40 bg-destructive/5 flex items-start gap-3">
          <WarningCircleIcon size={20} weight="fill" className="text-destructive mt-0.5 shrink-0" aria-hidden />
          <div className="min-w-0">
            <p className="text-destructive font-semibold" role="alert">
              {t("credit.loadError")}
            </p>
            <p className="text-muted-foreground mt-1 text-sm break-words">{payments.error}</p>
            <Link href={placeTabHref(id, "credits")} className={cn(ACTION, QUIET, "mt-4")}>
              Try again
            </Link>
          </div>
        </Card>
      )}
    </div>
  );
}
