"use client";

import { useEffect, useState } from "react";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { checkPartnerCode, type PlacePremier, type PremierShop, removeSavedPartnerCode, type SavedPartnerCode, startPremier } from "@/lib/api/premier";
import { PlainCard } from "@/components/place-manage/SettingsRows";
import { useLanguage, useT } from "@/i18n/useT";
import { CTA_BUTTON_CLASS, ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { asCode, PartnerCodeField, SavedCodeStrip, type CodeState } from "./PartnerCode";
import { LEVEL_NAME, packLabel, REFUSED } from "./premier-plans";
import { CurrentMark, Tier } from "./Tier";

/** The pause after the last keystroke before a typed code is checked. */
const CODE_PAUSE_MS = 450;

/** What each plan gives, as checklist rows. The paid
 *  levels (keyed pro and max, the catalog's names) name their perks only (MESITA-6553, Pato: "it's just publicity"). */
const FEATURES: Record<"free" | "pro" | "max", string[]> = {
  // Free still names everything a place gets (MESITA-6731), in three lines like
  // Premier's (MESITA-7260, Pato: "write simpler cleaner for the plans").
  free: [1, 2, 3].map((n) => `premier.feat.free.${n}`),
  pro: [1, 2, 3].map((n) => `premier.feat.pro.${n}`),
  max: [1, 2].map((n) => `premier.feat.max.${n}`),
};

/** The plans, side by side where the page has room and stacked where it
 *  doesn't (MESITA-7106): Free (white) and Premier (the dark card with a gold
 *  button, MESITA-6553). Prices come from the owner's shop when it is open
 *  (`genesis_premier_plans`), else from the catalog; a plan the server
 *  offers gets its button, a refused one its reason, and without a shop the
 *  catalog's line says who buys it. The purchase just back from Checkout,
 *  the Partner code and the no-refunds line sit with the plans. */
export function PlanTiers({
  placeId,
  flowId,
  level,
  catalog,
  shop,
  subscriptions = false,
  subscribed = false,
  owner = false,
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
  /** premier_subscriptions is on: Subscribe buttons, priced from the catalog. */
  subscriptions?: boolean;
  /** A subscription runs: its own card steers it, the plan cards only mark it. */
  subscribed?: boolean;
  /** The caller holds the owner seat (only the owner subscribes). */
  owner?: boolean;
  editor: boolean;
  polling: boolean;
  gaveUp: boolean;
  /** The line under the plans while nothing is sold here: who buys them. */
  footnote?: string | null;
}) {
  const t = useT();
  const { language } = useLanguage();
  const [busy, setBusy] = useState<1 | 2 | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [codeState, setCodeState] = useState<CodeState>({ kind: "empty" });
  // The place's saved code (MESITA-6554) and whether the owner is changing it.
  const [savedCode, setSavedCode] = useState<SavedPartnerCode | null>(shop?.saved_code ?? null);
  const [editing, setEditing] = useState(false);
  const [codeNote, setCodeNote] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  function onType(raw: string) {
    const code = asCode(raw);
    // A space or a lower-case twin of the same code changes nothing.
    if (code === typed) return;
    setTyped(code);
    setCodeNote(null);
    setCodeState(code ? { kind: "checking" } : { kind: "empty" });
  }

  // Check the typed code after a pause; a newer keystroke drops the answer.
  useEffect(() => {
    if (!typed) return;
    let stale = false;
    const timer = setTimeout(async () => {
      let res: Awaited<ReturnType<typeof checkPartnerCode>>;
      try {
        res = await checkPartnerCode(placeId, typed);
      } catch {
        res = { ok: false, error: t("premier.codeUnchecked"), code: null };
      }
      if (stale) return;
      if (res.ok && res.data.saved) {
        // Kept for the place: the field gives way to the strip.
        setSavedCode({ code: res.data.code, status: "ok", discount_percent: res.data.discountPercent });
        setEditing(false);
        setTyped("");
        setCodeState({ kind: "empty" });
        setCodeNote(t("premier.codeSaved"));
        return;
      }
      if (res.ok) setCodeNote(t("premier.codeNotSaved"));
      setCodeState(
        res.ok
          ? { kind: "ok", code: res.data.code, percent: res.data.discountPercent }
          : { kind: "bad", message: res.code === "code_unreadable" ? t("premier.codeUnchecked") : res.error },
      );
    }, CODE_PAUSE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [placeId, typed, t]);

  const packs = shop?.packs ?? [];
  // A reader the server refuses every plan as owner_only (an editor, or a
  // seat that may not buy) reads one line and no button.
  const ownerOnly = Boolean(shop) && (editor || (packs.length > 0 && packs.every((p) => p.code === "owner_only")));
  const offered = packs.filter((p) => p.available);
  const showCode = Boolean(shop?.partner_codes) && offered.length > 0 && !ownerOnly;
  // The strip stands for the saved code; the field is for a first code or a change.
  const strip = showCode && savedCode !== null && !editing;
  const savedApplies = strip && savedCode?.status === "ok";
  const withCode = showCode && (codeState.kind === "ok" || savedApplies);
  const appliedCode = codeState.kind === "ok" ? codeState.code : savedApplies ? (savedCode?.code ?? null) : null;
  const percentOff = codeState.kind === "ok" ? codeState.percent : (savedCode?.discount_percent ?? 0);
  // A typed code that is unchecked or wrong never reaches Stripe, nor does a
  // saved code that stopped working, nor a half-made change (the server would
  // apply the saved code the page no longer shows).
  const codeBlocks = showCode &&
    (strip ? !savedApplies : (typed !== "" && codeState.kind !== "ok") || (typed === "" && savedCode !== null));

  async function remove() {
    setRemoving(true);
    setError(null);
    const res = await removeSavedPartnerCode(placeId);
    setRemoving(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setSavedCode(null);
    setEditing(false);
    setTyped("");
    setCodeState({ kind: "empty" });
    setCodeNote(null);
  }

  async function buy(tier: 1 | 2) {
    if (codeBlocks) return;
    setBusy(tier);
    setError(null);
    const res = await startPremier(placeId, tier, `${window.location.origin}/places/${placeId}/premier`, appliedCode, flowId);
    if (res.ok) {
      window.location.assign(res.data.url);
      return;
    }
    setBusy(null);
    // The start checks the code again: a refusal there is the field's word,
    // or the strip's when the code was the saved one.
    // The code's not-found is code_not_found (MESITA-5893); not_found is the place's.
    // MESITA-6698: code_first_only, the place already paid for Premier.
    if (res.code === "code_first_only") {
      setCodeState({ kind: "bad", message: res.error });
      return;
    }
    if (res.code === "code_not_found" || res.code === "expired" || res.code === "own_code") {
      if (strip && savedCode) {
        setSavedCode({ code: savedCode.code, status: res.code === "code_not_found" ? "not_found" : res.code });
        return;
      }
      setCodeState({ kind: "bad", message: res.error });
      return;
    }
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
    if (subscriptions) {
      if (current) return <CurrentMark dark={dark} />;
      if (subscribed) return null;
      if (!owner) {
        return (
          <p className={cn("flex items-start gap-2 text-sm", dark ? "text-neutral-300" : "text-muted-foreground")}>
            <LockSimpleIcon size={16} weight="bold" className="mt-0.5 shrink-0" aria-hidden />
            <span>{t("premier.ownerOnly")}</span>
          </p>
        );
      }
      return (
        <button
          type="button"
          onClick={() => buy(tier)}
          disabled={busy !== null || polling}
          className={cn(CTA_BUTTON_CLASS, "h-12 w-full justify-center disabled:opacity-60", dark && "bg-[#E9C46A] text-neutral-950")}
        >
          {busy === tier ? "Opening checkout…" : `Subscribe to ${LEVEL_NAME[tier]}`}
        </button>
      );
    }
    const pack = offered.find((p) => p.tier === tier) ?? packs.find((p) => p.tier === tier && p.code && REFUSED.has(p.code) && p.code !== "owner_only" && p.code !== "downgrade");
    if (pack?.available && !ownerOnly) {
      const { action: words } = packLabel(t, pack, language);
      return (
        <button
          type="button"
          onClick={() => buy(pack.tier)}
          disabled={busy !== null || polling || codeBlocks}
          className={cn(
            CTA_BUTTON_CLASS,
            "h-12 w-full justify-center disabled:opacity-60",
            dark && "bg-[#E9C46A] text-neutral-950",
          )}
        >
          {busy === pack.tier ? "Opening checkout…" : words}
        </button>
      );
    }
    if (current) return <CurrentMark dark={dark} />;
    if (ownerOnly) {
      return (
        <p className={cn("flex items-start gap-2 text-sm", dark ? "text-neutral-300" : "text-muted-foreground")}>
          <LockSimpleIcon size={16} weight="bold" className="mt-0.5 shrink-0" aria-hidden />
          <span>{t("premier.ownerOnly")}</span>
        </p>
      );
    }
    if (pack?.code) return <p className={cn("text-sm", dark ? "text-neutral-300" : "text-muted-foreground")}>{t(`premier.refused.${pack.code}`)}</p>;
    return <p className={cn("text-sm", dark ? "text-neutral-300" : "text-muted-foreground")}>{t("premier.catalogNote")}</p>;
  }

  /** The tier's price: the shop's pack (the code's price when one applies), else the catalog. */
  function price(tier: 1 | 2): { cents: number; was: number | null; period: string; until: string | null } | null {
    const pack = offered.find((p) => p.tier === tier) ?? packs.find((p) => p.tier === tier);
    if (pack) {
      const { period, until } = packLabel(t, pack, language);
      const coded = withCode && typeof pack.with_code_cents === "number" ? pack.with_code_cents : null;
      return { cents: coded ?? pack.price_cents, was: coded !== null ? pack.price_cents : null, period, until };
    }
    const c = catalog.find((x) => x.tier === tier);
    if (!c) return null;
    return { cents: c.price_cents, was: null, period: c.days >= 365 && c.days <= 366 ? t("premier.perYear") : t("premier.forDays", { count: c.days }), until: null };
  }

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
        {([1] as const).map((tier) => {
          const p = price(tier);
          return (
            <Tier
              key={tier}
              name={LEVEL_NAME[tier]}
              flag={level === tier ? t("premier.currentPlan") : null}
              amount={p ? moneyLabel(p.cents, currency) : "—"}
              was={p?.was != null ? moneyLabel(p.was, currency) : null}
              period={p?.period ?? ""}
              note={subscriptions ? t("premier.sub.renewsYearly") : p?.until && level === tier ? t("premier.until", { date: p.until }) : t("premier.oneYear")}
              features={FEATURES[tier === 1 ? "pro" : "max"]}
              codeLine={savedApplies && p?.was != null ? t("premier.withSavedCode", { percent: percentOff }) : null}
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
          {footnote ? <p className="text-muted-foreground text-sm">{footnote}</p> : null}
          {noRefund ? <p className="text-muted-foreground text-xs">{noRefund}</p> : null}
        </div>
      ) : null}

      {showCode ? (
        <PlainCard title="Referral code">
          <div className="border-hairline flex flex-col gap-1.5 border-t px-4 py-4 sm:px-6">
          {strip && savedCode ? (
            <SavedCodeStrip
              saved={savedCode}
              disabled={busy !== null || polling || removing}
              onChange={() => {
                setEditing(true);
                setCodeNote(null);
              }}
              onRemove={remove}
            />
          ) : (
            <PartnerCodeField
              value={typed}
              state={codeState}
              disabled={busy !== null || polling}
              onChange={onType}
              onCancel={savedCode
                ? () => {
                  setEditing(false);
                  setTyped("");
                  setCodeState({ kind: "empty" });
                  setCodeNote(null);
                }
                : null}
            />
          )}
          {codeNote ? <p className="text-muted-foreground text-sm" role="status">{codeNote}</p> : null}
          </div>
        </PlainCard>
      ) : null}
    </div>
  );
}
