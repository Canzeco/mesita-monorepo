"use client";

// Premier, a plan page (MESITA-6297): a top card with the plan running now
// (Free, Pro or Max, the Premier seal) and the ad counts; then Free · Pro ·
// Max side by side, full width from `lg` (stacked below), each with its
// price, what it gives and its button, the current plan marked; then the
// Upgrade days, running and queued: a table from `sm`, one stacked row each
// below it, so nothing scrolls sideways at 375 px.
// Pro and Max show a place higher; guests see it marked Promoted, never a
// multiplier (MESITA-6389).
//
// With genesis_premier_plans on (MESITA-5749; the read carries `shop`) the
// owner manages the plan here: the plan running now and its end date, then
// the plan cards carry the read's offer (Buy Pro, Buy Max, Upgrade to Max for
// the difference with the same end date, Renew), each with the server's
// amount in its currency (moneyLabel) and its period. A button goes to Stripe Checkout
// through business-premier-start; on return (`?refill=`) the page polls the
// read until the purchase settles. An editor reads the plan and the counts
// and no button. Off, the page reads as before: read-only, guests upgrade the
// place from the Mesita app.
//
// With genesis_partners on too (MESITA-5763; the read's `partner_codes`) an
// optional Partner code field sits above the plans. The code is upper-cased
// as typed and checked after a pause (business-partner-code-check, for this
// place): a valid one shows a tick and the discount, and every plan shows
// the server's price with a code (`with_code_cents`) beside the struck list
// price; a wrong one says why. While a typed code is unchecked or wrong no
// button leads to Stripe. The start sends the code and the server checks it
// again.
//
// The place keeps its code (MESITA-6554, Pato 2026-12-09: "not being required
// to input code every time"): the first code that checks valid here is saved
// for the place (business-partner-code-check with save), and from then on the
// field gives way to a strip above the plans: the code, a green "10% off"
// box, Change and Remove. Pro and Max say "10% off with your saved code" and
// show the code's price; every Buy, Upgrade and Renew sends it, and the start
// checks it again (the server also applies it by itself when the owner sends
// none). A saved code that stopped working says why in the strip and keeps
// the buttons off until it is changed or removed. Change opens the field
// (Cancel goes back); Remove stops future discounts only.
//
// Off, the read's `catalog` (MESITA-6246, Pato: "show, no buy button") prices
// the same Pro and Max cards, which say guests buy them in the Mesita app. No button: a place is
// never billed (MESITA-5423).
//
// With premier_subscriptions on (MESITA-6473; the read's `subscriptions`)
// Premier is a yearly Stripe subscription: the plan cards carry Subscribe to
// Pro / Subscribe to Max for the owner while none runs (the same
// business-premier-start, which opens a subscription Checkout), and the
// running one shows in its own card: tier, renewal date, the yearly price,
// who pays, the renewal toggle (business-premier-renewal, MESITA-6468; back
// on only for the owner who pays), Upgrade to Max for the owner who pays a Pro
// (prorated, business-premier-start with tier 2) and Manage card and
// invoices (Stripe's Customer Portal, business-premier-portal-start). No
// downgrade: Max to Pro is renewal off, then Pro once it ends.
//
// Every level, date, amount and count is the server's (business-premier-get).
// Sentences read from the console catalogs (premier.*); buttons, labels and
// the plan names stay English (Spanglish by design, Docs › Design §B Voice).
// The no-refunds line is the configured one, in the reader's language.

import { useEffect, useState } from "react";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { PremierRosette } from "@mesita/place-profile";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import {
  checkPartnerCode,
  getPremier,
  openPremierPortal,
  type PlacePremier,
  type PremierPack,
  type PremierShop,
  type PremierSubscription,
  removeSavedPartnerCode,
  type SavedPartnerCode,
  setPremierRenewal,
  startPremier,
  upgradePremierToMax,
} from "@/lib/business-api";
import { INPUT_BASE } from "@/components/ui/manage";
import { Card, LoadFailed } from "@/components/shell/Page";
import { useLanguage, useT } from "@/i18n/useT";
import { day } from "@/lib/format";
import { REFILL_ORIGIN } from "@/lib/premier-origin";
import { placeTabHref } from "@/lib/routes";
import { CTA_BUTTON_CLASS, ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

/** The level's name, index = Premier level. A product name: English always. */
const LEVEL_NAME = ["No Premier", "Pro", "Max"] as const;

const levelOf = (n: number) => (n === 1 || n === 2 ? n : 0);

/** The refusals the owner reads in words (premier.refused.<code>). A code
 *  missing here hides the plan (downgrade: Pro can't replace a running Max;
 *  owner_only: the editor line says it once). */
const REFUSED = new Set([
  "archived",
  "unlisted",
  "paid_higher",
  "cap_reached",
  "upgrade_needed",
  "no_pro",
  "in_progress",
  "stripe_unavailable",
  "not_available",
  "owner_only",
  "below_minimum",
]);

/** Purchase statuses still moving: the page keeps reading until they settle. */
const SETTLING = new Set(["open", "paid"]);
const POLL_MS = 2500;
const POLL_TRIES = 24;

/** The pause after the last keystroke before a typed code is checked. */
const CODE_PAUSE_MS = 450;
/** A code as it is stored: capitals and digits, at most 15 (partner_codes.code). */
const CODE_MAX = 15;

/** The Partner code field's state: nothing typed, waiting for the pause or
 *  the server, a valid code (as stored, with its percent), or the sentence
 *  for what is wrong. */
type CodeState =
  | { kind: "empty" }
  | { kind: "checking" }
  | { kind: "ok"; code: string; percent: number }
  | { kind: "bad"; message: string };

type T = ReturnType<typeof useT>;

/** The typed text as a code: no spaces, capitals. */
function asCode(raw: string): string {
  return raw.replace(/\s+/g, "").toUpperCase().slice(0, CODE_MAX);
}

/** The visibility a level gives, in the guest Upgrade's words (MESITA-3910). */
function visibility(t: T, level: 0 | 1 | 2): string {
  return t(`premier.visibility${level}`);
}

/** The button's words (English) and the plan's period, from the server's
 *  kind: a new plan reads "per year" (or its days), an upgrade "the
 *  difference" with the same end date, a renewal its new end date. */
function packLabel(t: T, p: PremierPack, lng?: string): { action: string; period: string; until: string | null } {
  const name = LEVEL_NAME[p.tier];
  const until = p.ends_at ? day(p.ends_at, undefined, lng) : null;
  switch (p.kind) {
    case "upgrade":
      return { action: `Upgrade to ${name}`, period: t("premier.periodUpgrade"), until };
    case "renew":
      return { action: `Renew ${name}`, period: t("premier.periodRenew"), until };
    default:
      return {
        action: `Buy ${name}`,
        period: p.days >= 365 && p.days <= 366 ? t("premier.perYear") : t("premier.forDays", { count: p.days }),
        until,
      };
  }
}

// THE PREMIER TAG, as guests see it (Pato, 2026-11-29, MESITA-5173: "premier
// is yellow now, not red"): the consumer app's gold, a 1px black border and
// a black rosette (place-profile's profile-summary, MESITA-5095).
function Seal() {
  return (
    <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-[#141414] bg-[#E9C46A] px-2.5 text-sm font-medium text-neutral-950">
      <PremierRosette decorative className="h-4 w-4" fill="#141414" check="#fff" />
      Premier
    </span>
  );
}

export function PremierPanel({
  placeId,
  sessionId,
  flowId = null,
  data: initial,
  loadError,
}: {
  placeId: string;
  sessionId: string | null;
  /** The upgrade flow (MESITA-6467), carried to business-premier-start. */
  flowId?: string | null;
  data: PlacePremier | null;
  loadError: string | null;
}) {
  const t = useT();
  const { language } = useLanguage();
  // Checkout's return: read again until the purchase leaves open/paid, then
  // drop `?refill=` so a reload doesn't ask about it again.
  const firstStatus = initial?.shop?.purchase?.status;
  const [data, setData] = useState(initial);
  const [polling, setPolling] = useState(Boolean(sessionId && firstStatus && SETTLING.has(firstStatus)));
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    if (!sessionId) return;
    if (!firstStatus || !SETTLING.has(firstStatus)) {
      window.history.replaceState(null, "", window.location.pathname);
      return;
    }
    let stopped = false;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (stopped) return;
      tries += 1;
      const res = await getPremier(placeId, sessionId);
      if (stopped) return;
      if (res.ok) setData(res.data);
      const status = res.ok ? res.data.shop?.purchase?.status : undefined;
      if (status && !SETTLING.has(status)) {
        setPolling(false);
        window.history.replaceState(null, "", window.location.pathname);
        return;
      }
      if (tries >= POLL_TRIES) {
        setPolling(false);
        setGaveUp(true);
        return;
      }
      timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [placeId, sessionId, firstStatus]);

  // A failed read: the kit's LoadFailed, as on every Business page
  // (MESITA-5802; one shared shape since MESITA-5811).
  if (!data) {
    return <LoadFailed title={t("premier.loadError")} message={loadError} retryHref={placeTabHref(placeId, "premier")} />;
  }

  const level = levelOf(data.level);
  const shown = data.ads.impressions;
  const opened = data.ads.taps;
  // With subscriptions on the packs are not sold: the subscription card and
  // the Subscribe buttons stand in for the shop (MESITA-6473).
  const shop = data.subscriptions ? null : data.shop;
  const sells = shop != null || data.subscriptions;
  const planName = level > 0 ? LEVEL_NAME[level] : t("premier.free");

  // A plan page (MESITA-6297, Pato 2026-12-07: "this doesn't look like some
  // subscription tier you can get"): the running plan on top, then Free · Pro
  // · Max side by side, full width, the current one marked, then the Upgrades.
  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <h2 className="font-display flex flex-wrap items-center gap-x-2 gap-y-1.5 text-2xl font-semibold tracking-tight">
            <span className="min-w-0 break-words">{t("premier.yourPlan", { plan: planName })}</span>
            {level > 0 ? <Seal /> : null}
          </h2>
          <p className="mt-1.5 text-sm">
            {shop?.plan ? (
              <span className="font-semibold">
                {t("premier.planUntil", { plan: `Premier ${LEVEL_NAME[shop.plan.tier]}`, date: day(shop.plan.ends_at, undefined, language) })}{" "}
              </span>
            ) : null}
            <span className="text-muted-foreground">{sells ? t("premier.aboutPlans") : t("premier.aboutGuests")}</span>
          </p>
        </div>
        {level > 0 || shown > 0 || opened > 0 ? (
          <dl className="grid grid-cols-2 gap-3">
            <div className="bg-muted/40 rounded-xl px-3.5 py-2.5">
              <dt className="text-muted-foreground text-xs">{t("premier.shown")}</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums">{shown.toLocaleString("en-US")}</dd>
            </div>
            <div className="bg-muted/40 rounded-xl px-3.5 py-2.5">
              <dt className="text-muted-foreground text-xs">{t("premier.opened")}</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums">{opened.toLocaleString("en-US")}</dd>
            </div>
          </dl>
        ) : null}
      </Card>

      {data.subscription ? (
        <SubscriptionCard placeId={placeId} sub={data.subscription} onChanged={(next) => setData({ ...data, subscription: next })} />
      ) : null}
      {sessionId && data.subscriptions && !data.subscription ? (
        <p className="bg-muted/60 rounded-xl px-3.5 py-2.5 text-sm" role="status">{t("premier.sub.waiting")}</p>
      ) : null}

      <PlanTiers
        placeId={placeId}
        flowId={flowId}
        level={level}
        catalog={data.catalog}
        shop={shop}
        subscriptions={data.subscriptions}
        subscribed={data.subscription != null}
        owner={data.role === "owner"}
        editor={data.role === "editor"}
        polling={polling}
        gaveUp={gaveUp}
      />

      <Card className="overflow-hidden p-0 sm:p-0">
        {data.upgrades.length > 0 ? (
          <>
            {/* A phone: one stacked row per Upgrade, nothing scrolls sideways. */}
            <ul className="divide-border divide-y sm:hidden">
              {data.upgrades.map((u) => (
                <li key={`${u.starts_at}-${u.ends_at}-${u.tier}`} className="px-5 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-semibold">{LEVEL_NAME[levelOf(u.tier)]}</span>
                    <span className="text-muted-foreground min-w-0 text-right text-sm">
                      {t(`premier.origin.${u.origin in REFILL_ORIGIN ? u.origin : "mesita"}`)}
                    </span>
                  </div>
                  <p className="text-muted-foreground mt-0.5 text-sm tabular-nums">
                    {day(u.starts_at, undefined, language)} – {day(u.ends_at, undefined, language)}
                  </p>
                </li>
              ))}
            </ul>
            <table className="hidden w-full border-collapse text-sm sm:table">
              <thead>
                <tr className="text-muted-foreground bg-muted/40 text-left">
                  <th scope="col" className="px-6 py-2.5 font-normal">Upgrade</th>
                  <th scope="col" className="px-3 py-2.5 font-normal">From</th>
                  <th scope="col" className="px-3 py-2.5 font-normal">Until</th>
                  <th scope="col" className="px-6 py-2.5 font-normal">From whom</th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {data.upgrades.map((u) => (
                  <tr key={`${u.starts_at}-${u.ends_at}-${u.tier}`}>
                    <td className="px-6 py-3 font-semibold">{LEVEL_NAME[levelOf(u.tier)]}</td>
                    <td className="px-3 py-3 tabular-nums">{day(u.starts_at, undefined, language)}</td>
                    <td className="px-3 py-3 tabular-nums">{day(u.ends_at, undefined, language)}</td>
                    <td className="px-6 py-3">
                      {/* The read tells the owner's purchase from a guest's (MESITA-5893). */}
                      {t(`premier.origin.${u.origin in REFILL_ORIGIN ? u.origin : "mesita"}`)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <p className="text-muted-foreground px-5 py-4 text-sm sm:px-6">
            {sells ? t("premier.noUpgradeShop") : t("premier.noUpgrade")}
          </p>
        )}
      </Card>
    </div>
  );
}

/** What each plan gives, as checklist rows: [key, included]. */
const FEATURES: Record<"free" | "pro" | "max", [string, boolean][]> = {
  free: [
    ["premier.feat.free.1", true],
    ["premier.feat.free.2", true],
    ["premier.featNo.1", false],
    ["premier.featNo.2", false],
  ],
  pro: [1, 2, 3, 4].map((n) => [`premier.feat.pro.${n}`, true]),
  max: [1, 2, 3].map((n) => [`premier.feat.max.${n}`, true]),
};

/** The three plans side by side: Free, Pro (recommended), Max (the dark
 *  card). Prices come from the owner's shop when it is open
 *  (`genesis_premier_plans`), else from the catalog; a plan the server
 *  offers gets its button, a refused one its reason, and without a shop the
 *  catalog's line says who buys it. The purchase just back from Checkout,
 *  the Partner code and the no-refunds line sit with the plans. */
function PlanTiers({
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
          className={cn(CTA_BUTTON_CLASS, "h-11 w-full justify-center disabled:opacity-60", dark && "bg-[#E9C46A] text-neutral-950")}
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
            "h-11 w-full justify-center disabled:opacity-60",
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
      const coded = withCode && typeof pack.with_code_cents === "number";
      return { cents: coded ? (pack.with_code_cents as number) : pack.price_cents, was: coded ? pack.price_cents : null, period, until };
    }
    const c = catalog.find((x) => x.tier === tier);
    if (!c) return null;
    return { cents: c.price_cents, was: null, period: c.days >= 365 && c.days <= 366 ? t("premier.perYear") : t("premier.forDays", { count: c.days }), until: null };
  }

  return (
    <div className="flex flex-col gap-4">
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

      {showCode ? (
        <div className="flex flex-col gap-1.5">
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
      ) : null}

      <ul className="grid items-stretch gap-4 lg:grid-cols-3">
        <Tier
          name={t("premier.free")}
          blurb={visibility(t, 0)}
          amount={moneyLabel(0, currency)}
          period={t("premier.always")}
          note={t("premier.freeNote")}
          features={FEATURES.free}
          cta={level === 0 ? <CurrentMark /> : null}
        />
        {([1, 2] as const).map((tier) => {
          const p = price(tier);
          const dark = tier === 2;
          return (
            <Tier
              key={tier}
              name={LEVEL_NAME[tier]}
              flag={level === tier ? t("premier.currentPlan") : tier === 1 && level === 0 ? t("premier.recommended") : null}
              blurb={visibility(t, tier)}
              amount={p ? moneyLabel(p.cents, currency) : "—"}
              was={p?.was != null ? moneyLabel(p.was, currency) : null}
              period={p?.period ?? ""}
              note={subscriptions ? t("premier.sub.renewsYearly") : p?.until ? t("premier.until", { date: p.until }) : t("premier.oneYear")}
              features={FEATURES[tier === 1 ? "pro" : "max"]}
              codeLine={savedApplies && p?.was != null ? t("premier.withSavedCode", { percent: percentOff }) : null}
              tone={tier === 1 ? "pro" : "max"}
              current={level === tier}
              cta={action(tier, level === tier, dark)}
            />
          );
        })}
      </ul>

      {error || noRefund ? (
        <div className="flex flex-col gap-2">
          {error ? <p className={ERROR_BOX_CLASS} role="alert">{error}</p> : null}
          {noRefund ? <p className="text-muted-foreground text-xs">{noRefund}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

/** The running subscription (MESITA-6473): tier, renewal date, the yearly
 *  price, who pays, the renewal toggle, Upgrade to Max and the Customer
 *  Portal. Every permission is the read's; the server refuses the rest. */
function SubscriptionCard({
  placeId,
  sub,
  onChanged,
}: {
  placeId: string;
  sub: PremierSubscription;
  onChanged: (next: PremierSubscription) => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const [busy, setBusy] = useState<"renewal" | "upgrade" | "portal" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const here = () => `${window.location.origin}/places/${placeId}/premier`;
  const date = sub.period_end ? day(sub.period_end, undefined, language) : null;
  // Turning renewal on is only offered where the server allows it.
  const toggleable = sub.can_toggle && (sub.renews || sub.can_turn_on);

  async function flip() {
    setBusy("renewal");
    setError(null);
    const res = await setPremierRenewal(placeId, !sub.renews);
    setBusy(null);
    if (res.ok) onChanged({ ...sub, renews: res.data.renews });
    else setError(res.error);
  }

  async function upgrade() {
    setBusy("upgrade");
    setError(null);
    setNote(null);
    const res = await upgradePremierToMax(placeId, here());
    if (res.ok && res.data.url) {
      window.location.assign(res.data.url);
      return;
    }
    setBusy(null);
    if (res.ok) setNote(t(res.data.pending ? "premier.sub.upgradePending" : "premier.sub.upgraded"));
    else setError(res.code === "upgrade_blocked_past_due" ? t("premier.sub.upgradePastDue") : res.error);
  }

  async function portal() {
    setBusy("portal");
    setError(null);
    const res = await openPremierPortal(here());
    if (res.ok) {
      window.location.assign(res.data.url);
      return;
    }
    setBusy(null);
    setError(res.error);
  }

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h3 className="font-display text-xl font-semibold tracking-tight">{t("premier.sub.title", { plan: `Premier ${LEVEL_NAME[sub.tier]}` })}</h3>
          <p className="mt-1 text-sm">
            {date ? <span className="font-semibold">{t(sub.renews ? "premier.sub.renewsOn" : "premier.sub.endsOn", { date })}</span> : null}
          </p>
          {sub.status === "past_due" ? (
            <p className="text-destructive mt-1 text-sm" role="status">{t("premier.sub.pastDue")}</p>
          ) : null}
        </div>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div className="bg-muted/40 rounded-xl px-3.5 py-2.5">
            <dt className="text-muted-foreground text-xs">{t("premier.sub.priceLabel")}</dt>
            <dd className="mt-0.5 font-semibold tabular-nums">{t("premier.sub.price", { amount: moneyLabel(sub.price_cents, sub.currency) })}</dd>
          </div>
          <div className="bg-muted/40 rounded-xl px-3.5 py-2.5">
            <dt className="text-muted-foreground text-xs">{t("premier.sub.payerLabel")}</dt>
            <dd className="mt-0.5 font-semibold">{t(sub.payer === "you" ? "premier.sub.payerYou" : "premier.sub.payerGuest")}</dd>
          </div>
        </dl>
      </div>

      {sub.can_toggle ? (
        <div className="flex flex-col gap-1">
          <label className="flex items-center gap-3 text-sm font-medium">
            <input
              type="checkbox"
              role="switch"
              checked={sub.renews}
              aria-checked={sub.renews}
              disabled={busy !== null || !toggleable}
              onChange={flip}
              className="size-5 accent-neutral-950"
            />
            Renew every year
          </label>
          {!sub.renews && !sub.can_turn_on ? <p className="text-muted-foreground text-sm">{t("premier.sub.guestRenewalOff")}</p> : null}
        </div>
      ) : (
        <p className="text-muted-foreground flex items-start gap-2 text-sm">
          <LockSimpleIcon size={16} weight="bold" className="mt-0.5 shrink-0" aria-hidden />
          <span>{t("premier.ownerOnly")}</span>
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        {sub.upgrade === "available" ? (
          <button
            type="button"
            onClick={upgrade}
            disabled={busy !== null}
            className={cn(CTA_BUTTON_CLASS, "h-11 justify-center bg-[#E9C46A] text-neutral-950 disabled:opacity-60")}
          >
            {busy === "upgrade" ? "Upgrading…" : "Upgrade to Max"}
          </button>
        ) : null}
        {sub.payer === "you" ? (
          <button
            type="button"
            onClick={portal}
            disabled={busy !== null}
            className="border-border hover:bg-muted h-11 rounded-full border px-5 text-sm font-semibold disabled:opacity-60"
          >
            {busy === "portal" ? "Opening…" : "Manage card and invoices"}
          </button>
        ) : null}
      </div>
      {sub.upgrade === "available" ? <p className="text-muted-foreground text-xs">{t("premier.sub.upgradeNote")}</p> : null}
      {sub.upgrade === "past_due" ? <p className="text-muted-foreground text-sm">{t("premier.sub.upgradePastDue")}</p> : null}
      {note ? <p className="bg-muted/60 rounded-xl px-3.5 py-2.5 text-sm" role="status">{note}</p> : null}
      {error ? <p className={ERROR_BOX_CLASS} role="alert">{error}</p> : null}
    </Card>
  );
}

function CurrentMark({ dark = false }: { dark?: boolean }) {
  const t = useT();
  return (
    <span
      className={cn(
        "flex h-11 w-full items-center justify-center rounded-full text-sm font-semibold",
        dark ? "bg-white/10 text-neutral-200" : "bg-muted text-muted-foreground",
      )}
    >
      {t("premier.currentPlan")}
    </span>
  );
}

/** One plan's card: name and multiplier, the price large, what it gives. */
function Tier({
  name,
  badge,
  flag,
  blurb,
  amount,
  was,
  period,
  note,
  features,
  codeLine,
  tone,
  current,
  cta,
}: {
  name: string;
  badge?: string;
  flag?: string | null;
  blurb: string;
  amount: string;
  was?: string | null;
  period: string;
  note: string;
  features: [string, boolean][];
  /** "10% off with your saved code" (MESITA-6554), while the saved code applies. */
  codeLine?: string | null;
  tone?: "pro" | "max";
  current?: boolean;
  cta: React.ReactNode;
}) {
  const t = useT();
  const dark = tone === "max";
  const muted = dark ? "text-neutral-400" : "text-muted-foreground";
  return (
    <li
      className={cn(
        "relative flex flex-col gap-5 rounded-3xl border p-6 sm:p-7",
        dark ? "border-neutral-950 bg-neutral-950 text-neutral-50" : "border-border bg-card",
        tone === "pro" && "border-foreground border-2 shadow-[0_18px_40px_-24px_rgba(0,0,0,0.45)]",
        current && !dark && tone !== "pro" && "ring-foreground/15 ring-2",
      )}
    >
      {flag ? (
        <span className="absolute -top-3 left-6 rounded-full border border-neutral-950 bg-[#E9C46A] px-3 py-1 text-xs font-semibold text-neutral-950">
          {flag}
        </span>
      ) : null}
      <div>
        <p className="font-display flex items-center gap-2 text-2xl font-semibold tracking-tight">
          {name}
          {badge ? (
            <span
              className={cn(
                "rounded-lg px-2 py-1 font-sans text-xs font-extrabold",
                dark ? "bg-[#F4212E] text-white" : "bg-[#E9C46A] text-neutral-950",
              )}
            >
              {badge}
            </span>
          ) : null}
        </p>
        <p className={cn("text-sm", muted)}>{blurb}</p>
      </div>
      <div>
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-display text-5xl font-semibold tracking-tight tabular-nums">{amount}</span>
          {was ? <span className={cn("text-sm tabular-nums line-through", muted)}>{was}</span> : null}
          <span className={cn("text-sm", muted)}>{period}</span>
        </p>
        <p className={cn("mt-1 text-sm", muted)}>{note}</p>
        {codeLine ? (
          <p className={cn("mt-1 text-sm font-medium", dark ? "[color:#7BD88F]" : "text-status-green-foreground")}>{codeLine}</p>
        ) : null}
      </div>
      {/* An empty slot keeps the checklists level across the three cards. */}
      <div className="min-h-11">{cta}</div>
      <ul className={cn("flex flex-col gap-2.5 border-t pt-5 text-sm", dark ? "border-white/10" : "border-border")}>
        {features.map(([key, on]) => (
          <li key={key} className={cn("flex items-start gap-2.5", !on && muted)}>
            <span
              aria-hidden
              className={cn(
                "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-xs font-bold",
                !on ? "bg-muted text-muted-foreground" : dark ? "bg-white/10 [color:#E9C46A]" : "bg-status-green text-status-green-foreground",
              )}
            >
              {on ? "✓" : "–"}
            </span>
            <span>{t(key)}</span>
          </li>
        ))}
      </ul>
    </li>
  );
}

/** The place's saved code (MESITA-6554): the code, a green "10% off" box
 *  (or why it no longer works), Change and Remove. */
function SavedCodeStrip({
  saved,
  disabled,
  onChange,
  onRemove,
}: {
  saved: SavedPartnerCode;
  disabled: boolean;
  onChange: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  const ok = saved.status === "ok";
  return (
    <div className="border-border bg-card flex flex-col gap-2 rounded-2xl border px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="text-muted-foreground text-sm">{t("premier.savedCodeLabel")}</span>
        <span className="font-mono text-base font-semibold tracking-wider">{saved.code}</span>
        {ok ? (
          <span className="bg-status-green text-status-green-foreground rounded-lg px-2 py-0.5 text-sm font-semibold">
            {t("premier.percentOff", { percent: saved.discount_percent ?? 0 })}
          </span>
        ) : null}
        <span className="ml-auto flex gap-2">
          <button
            type="button"
            onClick={onChange}
            disabled={disabled}
            className="border-border hover:bg-muted h-9 rounded-full border px-4 text-sm font-semibold disabled:opacity-60"
          >
            {t("premier.savedCodeChange")}
          </button>
          <button
            type="button"
            onClick={onRemove}
            disabled={disabled}
            className="border-border hover:bg-muted h-9 rounded-full border px-4 text-sm font-semibold disabled:opacity-60"
          >
            {t("premier.savedCodeRemove")}
          </button>
        </span>
      </div>
      <p className={cn("text-sm", ok ? "text-muted-foreground" : "text-destructive")} role="status">
        {ok ? t("premier.savedCodeNote") : t(`premier.savedRefused.${saved.status}`)}
      </p>
    </div>
  );
}

/** The optional Partner code: capitals as typed, then a tick and the
 *  discount, or the server's sentence for what is wrong. With a saved code
 *  (MESITA-6554) it is the change, and Cancel goes back to the strip. */
function PartnerCodeField({
  value,
  state,
  disabled,
  onChange,
  onCancel = null,
}: {
  value: string;
  state: CodeState;
  disabled: boolean;
  onChange: (v: string) => void;
  onCancel?: (() => void) | null;
}) {
  const t = useT();
  const bad = state.kind === "bad";
  return (
    <div className="flex flex-col gap-1.5 sm:max-w-xs">
      <label htmlFor="partner-code" className="text-sm font-medium">
        Referral code <span className="text-muted-foreground font-normal">(optional)</span>
      </label>
      <div className="flex items-center gap-2">
      <input
        id="partner-code"
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        maxLength={CODE_MAX}
        autoComplete="off"
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        aria-invalid={bad || undefined}
        aria-describedby="partner-code-state"
        className={cn(INPUT_BASE, "h-11 min-w-0 flex-1 px-3.5 font-mono text-base tracking-wider uppercase sm:text-sm", bad && "border-destructive/60")}
      />
      {onCancel ? (
        <button
          type="button"
          onClick={onCancel}
          disabled={disabled}
          className="border-border hover:bg-muted h-11 shrink-0 rounded-full border px-4 text-sm font-semibold disabled:opacity-60"
        >
          {t("premier.codeCancel")}
        </button>
      ) : null}
      </div>
      <p id="partner-code-state" role="status" aria-live="polite" className="min-h-5 text-sm">
        {state.kind === "checking" ? <span className="text-muted-foreground">{t("premier.checking")}</span> : null}
        {state.kind === "ok" ? (
          <span className="text-status-green-foreground font-medium">
            <span aria-hidden>✓ </span>
            {t("premier.percentOff", { percent: state.percent })}
          </span>
        ) : null}
        {bad ? <span className="text-destructive">{state.message}</span> : null}
      </p>
    </div>
  );
}
