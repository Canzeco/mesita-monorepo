"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PlainCard, ROW_ACTION_CLASS, ROW_PAD } from "@/components/place-manage/SettingsRows";
import { useBrowserTimezone } from "@/components/organization/OrganizationPlacesCard";
import { ConfirmDialog } from "@/components/ui/manage";
import { useLanguage, useT } from "@/i18n/useT";
import { moveOrganizationPlace, type PlaceOffer } from "@/lib/api/organization";
import { attempt } from "@/lib/attempt";
import { day, money, when } from "@/lib/monitor-format";
import { commerceHref } from "@/lib/routes";
import { cn } from "@/lib/utils";

type Held = { owed_cents: number; currency: string | null };

/** Places another person offered you (MESITA-7469, MESITA-7477). You can
 *  accept from 24 hours after the offer. Accepting makes the place yours, in
 *  your own organization, with the credit its guests hold, and cannot be
 *  undone: the dialog says the amount, and asks again when it rose since the
 *  page was read. Then it opens the place's Commerce steps, because it sells
 *  nothing until you connect Stripe and sign. */
export function PlaceOffersCard({ offers }: { offers: PlaceOffer[] }) {
  const t = useT();
  const router = useRouter();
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
      moveOrganizationPlace(
        offer.place_id,
        action === "accept" && shown ? { action, owed_cents: shown.owed_cents, ...(shown.currency ? { currency: shown.currency } : {}) } : { action },
      ),
    );
    setBusy(false);
    if (!r.ok) {
      if (r.code === "changed" && "owed_cents" in r && typeof r.owed_cents === "number") {
        setFresh({ owed_cents: r.owed_cents, currency: r.currency ?? null });
        return setError(t("organization.takeChanged", { amount: r.currency ? money(r.owed_cents, r.currency) : String(r.owed_cents / 100) }));
      }
      // No answer, or a 500: the server may have written it. Show what is true.
      if (!("status" in r) || r.status >= 500) router.refresh();
      return setError(r.code ? t(`organization.refused.${r.code}`, { defaultValue: r.error }) : r.error);
    }
    setAsking(null);
    if (action === "accept") return router.push(commerceHref(offer.place_id, "setup"));
    router.refresh();
  }

  const name = (o: PlaceOffer) => o.name ?? t("places.unnamed");
  const waits = (o: PlaceOffer) => (o.opens_at ? new Date(o.opens_at).getTime() > openedAt : false);
  const credit = asking ? held(asking.offer) : null;
  return (
    <PlainCard title={t("organization.label.offeredToYou")}>
      <ul className="divide-hairline border-hairline divide-y border-t">
        {offers.map((o) => (
          <li key={o.place_id} className={cn("flex flex-col gap-3 text-sm sm:flex-row sm:items-center", ROW_PAD)}>
            {o.photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={o.photo} alt="" className="size-8 shrink-0 rounded-lg object-cover" />
            ) : (
              <span className="bg-muted size-8 shrink-0 rounded-lg" aria-hidden />
            )}
            <div className="min-w-0 flex-1">
              <p className="font-semibold break-words">{name(o)}</p>
              <p className="text-muted-foreground break-words">{t("organization.offerFrom", { from: o.from ?? t("general.label.unnamed") })}</p>
              {o.opens_at && o.ends_at ? (
                <p className="text-muted-foreground">
                  {waits(o) ? `${t("organization.offerOpens", { opens: when(o.opens_at, timezone, language) })} ` : null}
                  {t("organization.offerEnds", { ends: day(o.ends_at, timezone, language) })}
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              {(["accept", "decline"] as const).filter((action) => action === "decline" || !waits(o)).map((action) => (
                <button
                  key={action}
                  type="button"
                  className={ROW_ACTION_CLASS}
                  onClick={() => {
                    setError(null);
                    setFresh(null);
                    setAsking({ offer: o, action });
                  }}
                >
                  {t(action === "accept" ? "organization.label.accept" : "organization.label.decline")}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={asking !== null}
        danger
        title={asking ? t(asking.action === "accept" ? "organization.takeTitle" : "organization.refuseTitle", { name: name(asking.offer) }) : ""}
        body={
          !asking ? null : asking.action === "decline" ? (
            t("organization.refuseBody")
          ) : (
            <>
              {credit ? (
                <p className="text-foreground font-medium">
                  {credit.owed_cents > 0 && credit.currency
                    ? t("organization.takeCredit", { amount: money(credit.owed_cents, credit.currency) })
                    : t("organization.takeNoCredit")}
                </p>
              ) : null}
              <ol className="mt-3 list-decimal space-y-1.5 pl-5">
                <li>{t("organization.takeStep1")}</li>
                <li>{t("organization.takeStep2")}</li>
                <li>{t("organization.takeStep3")}</li>
              </ol>
              <p className="text-foreground mt-3 font-semibold">{t("organization.cannotUndo")}</p>
            </>
          )
        }
        confirmLabel={t(asking?.action === "decline" ? "organization.label.decline" : "organization.label.accept")}
        busy={busy}
        error={error}
        onConfirm={() => void answer()}
        onCancel={() => setAsking(null)}
      />
    </PlainCard>
  );
}
