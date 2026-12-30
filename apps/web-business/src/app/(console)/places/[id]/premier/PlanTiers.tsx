"use client";

import { useState } from "react";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { type PlacePremier, type PremierShop, startPremier } from "@/lib/api/premier";
import { useLanguage, useT } from "@/i18n/useT";
import { useCapabilities } from "@/lib/place-tab";
import { CTA_BUTTON_CLASS, ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { levelName, packLabel, REFUSED } from "./premier-plans";
import { CurrentMark, REWARDS_PERK, Tier } from "./Tier";

/** What each plan gives, as checklist rows. The paid
 *  level (keyed pro, the catalog's name) names its perks only (MESITA-6553, Pato: "it's just publicity"). */
const FEATURES: Record<"free" | "pro", string[]> = {
  // DESIGN A (MESITA-7468, Pato: "rewrite the perks of premier. keep it
  // cleaner", "the perk … is just more visibility on the app", "that and the
  // premier tag"): Premier has two perks and Free one. Each is a bold lead
  // (`premier.feat.*`) over one sentence (`premier.featSay.*`).
  free: [1].map((n) => `premier.feat.free.${n}`),
  pro: [1, 2].map((n) => `premier.feat.pro.${n}`),
};

/** The plans, side by side where the page has room and stacked where it
 *  doesn't (MESITA-7106): Free (white) and Premier (the dark card with a gold
 *  button, MESITA-6553). Prices come from the owner's shop when it is open
 *  (`genesis_premier_plans`), else from the catalog; a plan the server
 *  offers gets its button, a refused one its reason, and without a shop the
 *  catalog's line says who buys it. The purchase just back from Checkout
 *  and the no-refunds line sit with the plans. */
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
  // The Rewards perk is drawn only while Rewards is on (MESITA-7711).
  const { rewards } = useCapabilities();
  const [busy, setBusy] = useState<1 | 2 | null>(null);
  const [error, setError] = useState<string | null>(null);

  const packs = shop?.packs ?? [];
  // A reader the server refuses every plan as owner_only (an editor, or a
  // seat that may not buy) reads one line and no button.
  const ownerOnly = Boolean(shop) && (editor || (packs.length > 0 && packs.every((p) => p.code === "owner_only")));
  const offered = packs.filter((p) => p.available);

  async function buy(tier: 1 | 2) {
    setBusy(tier);
    setError(null);
    const res = await startPremier(placeId, tier, `${window.location.origin}/places/${placeId}/premier`, flowId);
    if (res.ok) {
      window.location.assign(res.data.url);
      return;
    }
    setBusy(null);
    setError(res.code && REFUSED.has(res.code) ? t(`premier.refused.${res.code}`) : res.error);
  }

  const purchase = shop?.purchase;
  // The configured no-refunds line in the reader's language; English when the
  // catalog has no Spanish twin or the reader is in another language.
  const noRefund = shop?.no_refund ? (language === "es-MX" && shop.no_refund.es ? shop.no_refund.es : shop.no_refund.en) : "";
  const currency = packs[0]?.currency ?? catalog[0]?.currency ?? "USD";

  /** The tier's call to action: Buy / Upgrade / Renew, a refusal, the lock,
   *  the catalog's line, or the Current plan mark. */
  function action(tier: 1 | 2, current: boolean, dark: boolean) {
    const pack = offered.find((p) => p.tier === tier) ?? packs.find((p) => p.tier === tier && p.code && REFUSED.has(p.code) && p.code !== "owner_only");
    if (pack?.available && !ownerOnly) {
      const { action: words } = packLabel(t, pack, language);
      return (
        <button
          type="button"
          onClick={() => buy(pack.tier)}
          disabled={busy !== null || polling}
          className={cn(
            CTA_BUTTON_CLASS,
            "h-12 w-full justify-center disabled:opacity-60",
            dark && "bg-ds-premier-gold text-ds-premier-ink",
          )}
        >
          {busy === pack.tier ? t("premier.label.openingCheckout") : words}
        </button>
      );
    }
    if (current) return <CurrentMark dark={dark} />;
    if (ownerOnly) {
      return (
        <p className={cn("flex items-start gap-2 text-ds-subhead", dark ? "text-ds-on-dark-muted" : "text-muted-foreground")}>
          <LockSimpleIcon size={16} weight="bold" className="mt-0.5 shrink-0" aria-hidden />
          <span>{t("premier.ownerOnly")}</span>
        </p>
      );
    }
    if (pack?.code) return <p className={cn("text-ds-subhead", dark ? "text-ds-on-dark-muted" : "text-muted-foreground")}>{t(`premier.refused.${pack.code}`)}</p>;
    return <p className={cn("text-ds-subhead", dark ? "text-ds-on-dark-muted" : "text-muted-foreground")}>{t("premier.catalogNote")}</p>;
  }

  /** The tier's price: the shop's pack, else the catalog. */
  function price(tier: 1 | 2): { cents: number; period: string; until: string | null } | null {
    const pack = offered.find((p) => p.tier === tier) ?? packs.find((p) => p.tier === tier);
    if (pack) {
      const { period, until } = packLabel(t, pack, language);
      return { cents: pack.price_cents, period, until };
    }
    const c = catalog.find((x) => x.tier === tier);
    if (!c) return null;
    return { cents: c.price_cents, period: c.days >= 365 && c.days <= 366 ? t("premier.perYear") : t("premier.forDays", { count: c.days }), until: null };
  }

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {purchase ? (
        <p className="bg-muted/60 rounded-xl px-4 py-3 text-ds-subhead font-medium" role="status" aria-live="polite">
          {purchase.line}
          {polling ? ` · ${t("premier.checking")}` : null}
          {gaveUp ? ` · ${t("premier.gaveUp")}` : null}
        </p>
      ) : purchase === null ? (
        <p className="text-muted-foreground bg-muted/60 rounded-xl px-4 py-3 text-ds-subhead" role="status">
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
        {([1] as const).map((tier) => {
          const p = price(tier);
          return (
            <Tier
              key={tier}
              name={levelName(tier)}
              flag={level === tier ? t("premier.currentPlan") : null}
              amount={p ? moneyLabel(p.cents, currency) : "—"}
              period={p?.period ?? ""}
              note={p?.until && level === tier ? t("premier.until", { date: p.until }) : t("premier.oneYear")}
              features={[...FEATURES.pro, ...(rewards ? [REWARDS_PERK] : [])]}
              dark
              cta={action(tier, level === tier, true)}
            />
          );
        })}
      </ul>
      </div>

      {error || footnote || noRefund ? (
        <div className="flex flex-col gap-2">
          {error ? <p className={ERROR_BOX_CLASS} role="alert">{error}</p> : null}
          {footnote ? <p className="text-muted-foreground text-ds-subhead">{footnote}</p> : null}
          {noRefund ? <p className="text-muted-foreground text-ds-caption-1">{noRefund}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
