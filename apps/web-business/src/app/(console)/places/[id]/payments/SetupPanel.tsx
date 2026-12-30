"use client";

// Commerce › Account once the place is onboarded (MESITA-7230): the accounts its
// four steps opened, in one box (./AccountsCard): the Stripe account, the
// Merchant account and the balance limit. Before that, Account is the steps
// themselves (./OnboardingView). Stripe's way back lands here.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { TestBand } from "@mesita/place-profile";
import { useT } from "@/i18n/useT";
import { getPlacePayments, type PlacePayments } from "@/lib/api/payments";
import { attempt } from "@/lib/attempt";
import { offersTestBand } from "@/lib/offers-switch";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { commerceHref } from "@/lib/routes";
import { AccountsCard } from "./AccountsCard";
import { openStripe, type StripeAct, stripeAsks, StripeRow } from "./StripeRow";

export function SetupPanel({ placeId, initial, back }: { placeId: string; initial: PlacePayments; back: "return" | "refresh" | null }) {
  const t = useT();
  const router = useRouter();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(back === "refresh" ? t("offers.stripeExpired") : null);
  const { account, can_edit: canEdit } = initial;

  // Mesita Capital's row was here (MESITA-8162): an old link to it opens Capital.
  const capital = initial.special !== null;
  useEffect(() => {
    if (capital && window.location.hash === "#special-capacity") router.replace(commerceHref(placeId, "capital", "special-capacity"));
  }, [capital, placeId, router]);

  async function stripe(act: StripeAct) {
    const asks = stripeAsks(account, act);
    if (asks && !window.confirm(t(asks))) return;
    setOpening(true);
    setError(null);
    const r = await openStripe(placeId, act, "payments");
    if (!r.ok) {
      setOpening(false);
      return setError(r.error);
    }
    if (r.data.url) return window.location.assign(r.data.url);
    // Kept (MESITA-7108): the server's answer redraws the page. The read
    // refreshes the stored account from Stripe first.
    await attempt(getPlacePayments(placeId));
    router.refresh();
    setOpening(false);
  }

  return (
    <>
      {offersTestBand(initial) ? <TestBand className="rounded-2xl px-5 sm:px-6" detail={t("offers.testBand")} /> : null}
      <AccountsCard
        placeId={placeId}
        initial={initial}
        stripeRow={<StripeRow account={account} opening={opening} disabled={!canEdit || opening} onAct={(act) => void stripe(act)} />}
      />
      {/* Back from Stripe's setup and the account is not ready yet (MESITA-5661). */}
      {back === "return" && account.state !== "ready" && !error ? <p className="text-muted-foreground text-ds-subhead">{t("onboard.stripeChecking")}</p> : null}
      {error ? (
        <p role="alert" className={cn(ERROR_BOX_CLASS, "bg-card sticky bottom-4 z-40")}>
          {error}
        </p>
      ) : null}
    </>
  );
}
