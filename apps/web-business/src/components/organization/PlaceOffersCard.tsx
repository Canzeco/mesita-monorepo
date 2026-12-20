"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PlainCard, ROW_ACTION_CLASS, ROW_PAD } from "@/components/place-manage/SettingsRows";
import { ConfirmDialog } from "@/components/ui/manage";
import { useT } from "@/i18n/useT";
import { moveOrganizationPlace, type PlaceOffer } from "@/lib/api/organization";
import { attempt } from "@/lib/attempt";
import { cn } from "@/lib/utils";

/** Places another person offered you (MESITA-7469). Accepting makes the place
 *  yours, in your own organization; it sells no credit until you connect
 *  Stripe and accept its Commerce terms. */
export function PlaceOffersCard({ offers }: { offers: PlaceOffer[] }) {
  const t = useT();
  const router = useRouter();
  const [asking, setAsking] = useState<{ offer: PlaceOffer; action: "accept" | "decline" } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function answer() {
    if (!asking) return;
    setBusy(true);
    setError(null);
    const r = await attempt(moveOrganizationPlace(asking.offer.place_id, { action: asking.action }));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setAsking(null);
    router.refresh();
  }

  const name = (o: PlaceOffer) => o.name ?? t("places.unnamed");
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
            </div>
            <div className="flex flex-wrap gap-2">
              {(["accept", "decline"] as const).map((action) => (
                <button
                  key={action}
                  type="button"
                  className={ROW_ACTION_CLASS}
                  onClick={() => {
                    setError(null);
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
        danger={asking?.action === "decline"}
        title={asking ? t(asking.action === "accept" ? "organization.takeTitle" : "organization.refuseTitle", { name: name(asking.offer) }) : ""}
        body={asking ? t(asking.action === "accept" ? "organization.takeBody" : "organization.refuseBody") : null}
        confirmLabel={t(asking?.action === "decline" ? "organization.label.decline" : "organization.label.accept")}
        busy={busy}
        error={error}
        onConfirm={() => void answer()}
        onCancel={() => setAsking(null)}
      />
    </PlainCard>
  );
}
