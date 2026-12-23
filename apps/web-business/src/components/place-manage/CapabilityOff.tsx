// A Monitor page whose capability is off (MESITA-4732, Pato's design review
// 2026-11-23): the list's empty frame, ONE centred line and ONE button,
// "Turn on in Payments", to that box on Offers. No pitch, no fake rows. When the
// page still has past rows, they show with one quiet line above instead.
//
// What counts as off is read from business-payments-get, the same answer
// the Offers page draws; a failed read never blocks a page (no line shows).

import Link from "next/link";
import { CurrencyDollarIcon } from "@phosphor-icons/react/dist/ssr";
import type { PlacePayments } from "@/lib/api/payments";
import { stripeTakesCards, vouchersLive } from "@/lib/offers-state";
import { commerceHref } from "@/lib/routes";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { getServerT } from "@/i18n/server";
import { MonitorCard } from "./MonitorFrame";

/** The Offers boxes a Monitor page can point at (ids on Commerce: Stripe on Account, the rest on Payments). */
type OffersAnchor = "stripe-account" | "prepaid-vouchers";

/** `line` is a catalog key (MESITA-5832), said in the owner's language. */
type CapabilityOffState = { line: "monitor.offStripe" | "monitor.offVouchers"; anchor: OffersAnchor };

/** Why a Monitor page has nothing new to show, or null when it is on. */
export function monitorCapabilityOff(kind: "vouchers" | "payouts", p: PlacePayments): CapabilityOffState | null {
  if (kind === "payouts") {
    return stripeTakesCards(p) ? null : { line: "monitor.offStripe", anchor: "stripe-account" };
  }
  // Vouchers: the same rule Offers draws (offers-state): Accept Prepayments
  // on, the Stripe Account taking cards, and Small or Big on.
  if (vouchersLive(p)) return null;
  return { line: "monitor.offVouchers", anchor: "prepaid-vouchers" };
}

function offersHref(placeId: string, anchor: OffersAnchor): string {
  return commerceHref(placeId, anchor === "stripe-account" ? "setup" : "manage", anchor);
}

/** The empty frame: the table's header row (when it is a table), the line and the button. */
export async function CapabilityOff({ placeId, off, columns }: { placeId: string; off: CapabilityOffState; columns?: string[] }) {
  const t = await getServerT();
  return (
    <MonitorCard>
      {columns?.length ? (
        <div className="overflow-hidden">
          <table className="w-full border-collapse" aria-hidden>
            <thead>
              <tr className="border-border border-b">
                {columns.map((c) => (
                  <th
                    key={c}
                    scope="col"
                    className="text-muted-foreground px-3 py-3 text-left text-ds-caption-1 font-semibold whitespace-nowrap first:pl-4 last:pr-4 sm:first:pl-5 sm:last:pr-5"
                  >
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
          </table>
        </div>
      ) : null}
      <div className="flex flex-col items-center gap-4 px-6 py-8 text-center">
        <p className="text-ds-subhead font-medium">{t(off.line)}</p>
        <Link
          href={offersHref(placeId, off.anchor)}
          // The page's one action: the brand's near-black (MESITA-5673).
          className={cn(
            "bg-action-business text-action-business-foreground inline-flex h-11 items-center gap-2 rounded-full px-5 text-ds-subhead font-semibold hover:opacity-90",
            FOCUS_RING_CLASS,
          )}
        >
          <CurrencyDollarIcon size={16} weight="bold" aria-hidden />
          {t("commerce.label.turnOnInCommerce")}
        </Link>
      </div>
    </MonitorCard>
  );
}

/** Past rows still show; this one quiet line sits above them. */
export async function CapabilityNote({ placeId, off }: { placeId: string; off: CapabilityOffState }) {
  const t = await getServerT();
  return (
    <p className="text-muted-foreground text-ds-subhead">
      {t(off.line)}.{" "}
      <Link href={offersHref(placeId, off.anchor)} className="text-foreground font-medium underline underline-offset-2">
        {t("commerce.label.turnOnInCommerce")}
      </Link>
    </p>
  );
}
