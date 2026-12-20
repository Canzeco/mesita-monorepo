"use client";

import { useState } from "react";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import type { PlacePremier, PremierShop, PremierSubscription } from "@/lib/api/premier";
import { useLanguage, useT } from "@/i18n/useT";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { levelName } from "./premier-plans";
import { SubscriptionAction, subscriptionNote } from "./SubscriptionAction";
import { CurrentMark, Tier } from "./Tier";

/** What each plan gives, as checklist rows. The paid
 *  levels (keyed pro and max, the catalog's names) name their perks only (MESITA-6553, Pato: "it's just publicity"). */
const FEATURES: Record<"free" | "pro" | "max", string[]> = {
  // DESIGN A (MESITA-7468, Pato: "rewrite the perks of premier. keep it
  // cleaner", "the perk … is just more visibility on the app", "that and the
  // premier tag"): Premier has two perks and Free one. Each is a bold lead
  // (`premier.feat.*`) over one sentence (`premier.featSay.*`).
  free: [1].map((n) => `premier.feat.free.${n}`),
  pro: [1, 2].map((n) => `premier.feat.pro.${n}`),
  max: [1].map((n) => `premier.feat.max.${n}`),
};

/** The plans, side by side where the page has room and stacked where it
 *  doesn't (MESITA-7106): Free (white) and Premier (the dark card with a gold
 *  button, MESITA-6553).
 *
 *  With the owner's shop open (`genesis_premier_plans`) Premier is sold here
 *  as a yearly subscription (MESITA-7478): the card reads the server's
 *  `subscribe` offer and the place's `subscription` for its price per year,
 *  when it renews, ends or first charges, and its one button
 *  (SubscriptionAction). Without a shop the catalog prices the card and its
 *  line says who buys it. The purchase just back from Checkout and the
 *  no-refunds line sit with the plans. A referral code is the one-time
 *  year's, bought in the Mesita app, so no code field shows here. */
export function PlanTiers({
  placeId,
  flowId,
  level,
  catalog,
  shop,
  editor,
  polling,
  gaveUp,
  footnote = null,
}: {
  placeId: string;
  flowId: string | null;
  level: 0 | 1 | 2;
  catalog: PlacePremier["catalog"];
  shop: PremierShop | null;
  editor: boolean;
  polling: boolean;
  gaveUp: boolean;
  /** The line under the plans while nothing is sold here: who buys them. */
  footnote?: string | null;
}) {
  const t = useT();
  const { language } = useLanguage();
  const [error, setError] = useState<string | null>(null);
  // The renewal as the owner just changed it; until then, the read's.
  const [changed, setChanged] = useState<PremierSubscription | null | undefined>(undefined);

  const subscription = changed !== undefined ? changed : (shop?.subscription ?? null);
  const subscribe = shop?.subscribe ?? null;
  const purchase = shop?.purchase;
  // The configured no-refunds line in the reader's language; English when the
  // catalog has no Spanish twin or the reader is in another language.
  const noRefund = shop?.no_refund ? (language === "es-MX" && shop.no_refund.es ? shop.no_refund.es : shop.no_refund.en) : "";
  const listed = catalog.find((c) => c.tier === 1) ?? null;
  const currency = subscription?.currency ?? subscribe?.currency ?? listed?.currency ?? "USD";
  // The yearly price: the running subscription's, the offer's, else the catalog's.
  const cents = subscription?.amount_cents ?? subscribe?.price_cents ?? listed?.price_cents ?? null;
  const muted = "text-sm text-neutral-300";

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {purchase ? (
        <p className="bg-muted/60 rounded-xl px-3.5 py-2.5 text-sm font-medium" role="status" aria-live="polite">
          {purchase.line}
          {polling ? ` · ${t("premier.checking")}` : null}
          {gaveUp ? ` · ${t("premier.gaveUp")}` : null}
        </p>
      ) : purchase === null ? (
        <p className="text-muted-foreground bg-muted/60 rounded-xl px-3.5 py-2.5 text-sm" role="status">
          {t("premier.notYours")}
        </p>
      ) : null}

      {/* The cards share the list's rows, so the prices, the buttons and the
          checklists line up across the two whatever each one says. */}
      <div className="@container">
      <ul className="grid gap-4 sm:gap-6 @2xl:grid-cols-2">
        <Tier
          name={t("premier.free")}
          amount={moneyLabel(0, currency)}
          period={t("premier.always")}
          features={FEATURES.free}
          cta={level === 0 ? <CurrentMark /> : null}
        />
        {/* Premier is one plan; Max is not sold or shown (MESITA-6696). */}
        <Tier
          name={levelName(1)}
          flag={level === 1 ? t("premier.currentPlan") : null}
          amount={cents !== null ? moneyLabel(cents, currency) : "—"}
          period={t("premier.perYear")}
          note={shop ? subscriptionNote(t, subscription, subscribe, language) : null}
          features={FEATURES.pro}
          dark
          cta={shop
            ? (
              <SubscriptionAction
                placeId={placeId}
                flowId={flowId}
                sub={subscription}
                offer={subscribe}
                ownerOnly={editor}
                locked={polling}
                onChanged={setChanged}
                onError={setError}
              />
            )
            : level === 1
            ? <CurrentMark dark />
            : <p className={cn(muted)}>{t("premier.catalogNote")}</p>}
        />
      </ul>
      </div>

      {error || footnote || noRefund ? (
        <div className="flex flex-col gap-2">
          {error ? <p className={ERROR_BOX_CLASS} role="alert">{error}</p> : null}
          {footnote ? <p className="text-muted-foreground text-sm">{footnote}</p> : null}
          {noRefund ? <p className="text-muted-foreground text-xs">{noRefund}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
