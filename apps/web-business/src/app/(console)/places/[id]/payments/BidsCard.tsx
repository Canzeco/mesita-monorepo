"use client";

// Payments › Bids (MESITA-6544): the place's Take bids switch
// (business-payment-set key `bids`, default On), where the notifications
// go, and that every bid is accepted by hand. Only with the `bids` flag on.
// Off needs no confirm: it is reversible and stops new bids only; a bid
// already sent can still be accepted. The owner and Mesita staff change it;
// the server refuses anyone else.

import { useState } from "react";
import Link from "next/link";
import { BellIcon, HandCoinsIcon, HandPointingIcon } from "@phosphor-icons/react/dist/ssr";
import { Card } from "@/components/shell/Page";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { Switch } from "@/components/ui/config";
import { setPlacePayment } from "@/lib/business-api";
import { attempt } from "@/lib/attempt";
import { placeTabHref } from "@/lib/routes";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { MARK, ROW, ROWS, TEXT } from "./rows";

export function BidsCard({ placeId, initialOn, canEdit }: { placeId: string; initialOn: boolean; canEdit: boolean }) {
  const t = useT();
  const [on, setOn] = useState(initialOn);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function flip() {
    const want = !on;
    setSaving(true);
    setError(null);
    const r = await attempt(setPlacePayment(placeId, "bids", want));
    setSaving(false);
    if (r.ok) setOn(r.data.bids !== false);
    else setError(r.error);
  }

  return (
    <div id="bids" className="min-w-0 scroll-mt-24">
      <Card className="flex flex-col overflow-hidden p-0 sm:p-0">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4 text-sm sm:flex-nowrap sm:px-6">
          <div className={cn("flex basis-full items-center gap-4 sm:basis-auto", TEXT)}>
            <span className="bg-muted text-foreground grid size-10 shrink-0 place-items-center rounded-xl">
              <HandCoinsIcon size={22} weight="bold" aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 className="font-sans text-base font-semibold">Bids</h2>
              <p className="text-muted-foreground">{on ? t("bids.takeBidsOn") : t("bids.takeBidsOff")}</p>
            </div>
          </div>
          <div className="flex w-full shrink-0 items-center justify-between gap-4 pl-14 sm:w-auto sm:justify-end sm:pl-0">
            <span aria-live="polite" className="flex items-center gap-2">
              <span className="text-sm font-semibold">Take bids</span>
              <StatusBox label={saving ? t("offers.saving") : on ? t("offers.on") : t("offers.off")} color="grey" dot={on && !saving} />
            </span>
            <Switch on={on} pending={saving || !canEdit} onClick={() => void flip()} label={`Take bids: ${on ? "on" : "off"}`} />
          </div>
        </header>
        {error ? <p role="alert" className={cn(ERROR_BOX_CLASS, "mx-5 mb-3 sm:mx-6")}>{error}</p> : null}
        <div className={ROWS}>
          <div className={ROW}>
            <span className={MARK} aria-hidden>
              <BellIcon size={18} />
            </span>
            <p className={TEXT}>{t("bids.notifications")}</p>
            <Link href={`${placeTabHref(placeId, "general")}#notifications`} className="shrink-0 font-semibold underline underline-offset-2">
              Edit
            </Link>
          </div>
          <div className={ROW}>
            <span className={MARK} aria-hidden>
              <HandPointingIcon size={18} />
            </span>
            <p className={TEXT}>{t("bids.byHand")}</p>
          </div>
        </div>
      </Card>
    </div>
  );
}
