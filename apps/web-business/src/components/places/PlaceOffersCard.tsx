"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PlaceFace, PlainCard, ROW_LINE, ROW_PILL, ROW_PILL_MAIN, RowCount } from "@/components/place-manage/SettingsRows";
import { useBrowserTimezone } from "@/components/places/OwnedPlacesCard";
import { ConfirmDialog } from "@/components/ui/manage";
import { useLanguage, useT } from "@/i18n/useT";
import { type PlaceOffer, transferPlace } from "@/lib/api/my-places";
import { attempt } from "@/lib/attempt";
import { day, money, when } from "@/lib/monitor-format";
import { useCapabilities } from "@/lib/place-tab";
import { commerceHref, placeTabHref } from "@/lib/routes";

type Held = { owed_cents: number; currency: string | null };

/** Places another person offered you (MESITA-7469, MESITA-7477). You can
 *  accept from 24 hours after the offer. Accepting makes the place yours, with
 *  the credit its guests hold, and cannot be
 *  undone: the dialog says the amount, and asks again when it rose since the
 *  page was read. Then it opens the place's Commerce steps, because it sells
 *  nothing until you connect Stripe and sign. */
export function PlaceOffersCard({ offers }: { offers: PlaceOffer[] }) {
  const t = useT();
  const router = useRouter();
  const paymentsOn = useCapabilities().payments;
  const { language } = useLanguage();
  const timezone = useBrowserTimezone();
  const [asking, setAsking] = useState<{ offer: PlaceOffer; action: "accept" | "decline" } | null>(null);
  /** What the server said guests hold, when it differs from what the page read. */
  const [fresh, setFresh] = useState<Held | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The page was rendered at one moment; whether an offer is open is read
  // then, and the server decides again on Accept.
  const [openedAt] = useState(() => Date.now());

  const held = (o: PlaceOffer): Held | null => fresh ?? (typeof o.owed_cents === "number" ? { owed_cents: o.owed_cents, currency: o.currency ?? null } : null);

  async function answer() {
    if (!asking) return;
    const { offer, action } = asking;
    const shown = held(offer);
    setBusy(true);
    setError(null);
    const r = await attempt(
      transferPlace(
        offer.place_id,
        action === "accept" && shown ? { action, owed_cents: shown.owed_cents, ...(shown.currency ? { currency: shown.currency } : {}) } : { action },
      ),
    );
    setBusy(false);
    if (!r.ok) {
      if (r.code === "changed" && "owed_cents" in r && typeof r.owed_cents === "number") {
        setFresh({ owed_cents: r.owed_cents, currency: r.currency ?? null });
        return setError(t("owner.takeChanged", { amount: r.currency ? money(r.owed_cents, r.currency) : String(r.owed_cents / 100) }));
      }
      // No answer, or a 500: the server may have written it. Show what is true.
      if (!("status" in r) || r.status >= 500) router.refresh();
      return setError(r.code ? t(`owner.refused.${r.code}`, { defaultValue: r.error }) : r.error);
    }
    setAsking(null);
    // MESITA-7700: with Payments off there is no Commerce page; its Profile opens.
    if (action === "accept") return router.push(paymentsOn ? commerceHref(offer.place_id, "setup") : placeTabHref(offer.place_id, "profile"));
    router.refresh();
  }

  const name = (o: PlaceOffer) => o.name ?? t("places.unnamed");
  const waits = (o: PlaceOffer) => (o.opens_at ? new Date(o.opens_at).getTime() > openedAt : false);
  const credit = asking ? held(asking.offer) : null;
  return (
    <PlainCard outside title={t("owner.label.offeredToYou")} right={<RowCount n={offers.length} />}>
      <ul className="divide-hairline divide-y">
        {offers.map((o) => (
          <li key={o.place_id} className={ROW_LINE}>
            <PlaceFace photo={o.photo} />
            <div className="min-w-0 flex-[1_1_12rem]">
              <p className="text-ds-subhead font-semibold break-words">{name(o)}</p>
              <p className="text-muted-foreground break-words">{t("owner.offerFrom", { from: o.from ?? t("general.label.unnamed") })}</p>
              {o.opens_at && o.ends_at ? (
                <p className="text-muted-foreground">
                  {waits(o) ? `${t("owner.offerOpens", { opens: when(o.opens_at, timezone, language) })} ` : null}
                  {t("owner.offerEnds", { ends: day(o.ends_at, timezone, language) })}
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              {(["decline", "accept"] as const).filter((action) => action === "decline" || !waits(o)).map((action) => (
                <button
                  key={action}
                  type="button"
                  className={action === "accept" ? ROW_PILL_MAIN : ROW_PILL}
                  onClick={() => {
                    setError(null);
                    setFresh(null);
                    setAsking({ offer: o, action });
                  }}
                >
                  {t(action === "accept" ? "owner.label.accept" : "owner.label.decline")}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={asking !== null}
        danger
        title={asking ? t(asking.action === "accept" ? "owner.takeTitle" : "owner.refuseTitle", { name: name(asking.offer) }) : ""}
        body={
          !asking ? null : asking.action === "decline" ? (
            t("owner.refuseBody")
          ) : (
            <>
              {credit ? (
                <p className="text-foreground font-medium">
                  {credit.owed_cents > 0 && credit.currency
                    ? t("owner.takeCredit", { amount: money(credit.owed_cents, credit.currency) })
                    : t("owner.takeNoCredit")}
                </p>
              ) : null}
              <ol className="mt-3 list-decimal space-y-2 pl-5">
                <li>{t("owner.takeStep1")}</li>
                <li>{t("owner.takeStep2")}</li>
                <li>{t("owner.takeStep3")}</li>
              </ol>
              <p className="text-foreground mt-3 font-semibold">{t("owner.cannotUndo")}</p>
            </>
          )
        }
        confirmLabel={t(asking?.action === "decline" ? "owner.label.decline" : "owner.label.accept")}
        busy={busy}
        error={error}
        onConfirm={() => void answer()}
        onCancel={() => setAsking(null)}
      />
    </PlainCard>
  );
}
