"use client";

// Premier. One full-width card says each thing once:
//   · the level guests see now (Pro or Max, the Premier seal), or none;
//   · how often an ad slot showed the place and how often a guest opened it;
//   · the Upgrade days, running and queued: a table from `sm`, one stacked
//     row each below it, so nothing scrolls sideways at 375 px.
// Pro and Max are paid visibility; guests see them marked Ad (package law).
//
// With genesis_premier_plans on (MESITA-5749; the read carries `shop`) the
// owner manages the plan here: the plan running now and its end date, then
// one card per plan the read offers (Buy Pro, Buy Max, Upgrade to Max for the
// difference with the same end date, Renew), each with the server's amount in
// its currency (moneyLabel) and its period. The cards sit side by side from
// `sm` and stack on a phone (MESITA-5792). A button goes to Stripe Checkout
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
// again. The field starts empty on every visit: nothing remembers the last
// code.
//
// Off, the read's `catalog` (MESITA-6246, Pato: "show, no buy button") draws
// Pro and Max read-only under the level: the name, what each gives, the
// price and period a guest pays in the Mesita app. No button: a place is
// never billed (MESITA-5423).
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
  type PlacePremier,
  type PremierPack,
  type PremierShop,
  startPremier,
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
  data: initial,
  loadError,
}: {
  placeId: string;
  sessionId: string | null;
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
  const shop = data.shop;

  return (
    <div className="flex flex-col gap-3">
      <Card className="overflow-hidden p-0 sm:p-0">
        <div className="px-5 py-5 sm:px-6">
          <h2 className="font-display flex flex-wrap items-center gap-x-2 gap-y-1.5 text-2xl font-semibold tracking-tight">
            <span className="min-w-0 break-words">
              {level > 0 ? `${LEVEL_NAME[level]} · ${visibility(t, level)}` : visibility(t, 0)}
            </span>
            {level > 0 ? <Seal /> : null}
          </h2>
          {shop ? (
            <p className="mt-1.5 text-sm">
              {shop.plan ? (
                <span className="font-semibold">
                  {t("premier.planUntil", { plan: `Premier ${LEVEL_NAME[shop.plan.tier]}`, date: day(shop.plan.ends_at, undefined, language) })}
                </span>
              ) : (
                <span className="font-semibold">{t("premier.noPlan")}</span>
              )}{" "}
              <span className="text-muted-foreground">{t("premier.aboutPlans")}</span>
            </p>
          ) : (
            <p className="text-muted-foreground mt-1.5 text-sm">{t("premier.aboutGuests")}</p>
          )}
          {level > 0 || shown > 0 || opened > 0 ? (
            <dl className="mt-4 grid max-w-sm grid-cols-2 gap-3">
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
        </div>

        {!shop && data.catalog.length > 0 ? (
          <div className="border-border border-t px-5 py-4 sm:px-6">
            <ul className="grid gap-3 sm:grid-cols-2">
              {data.catalog.map((c) => (
                <li key={c.tier} className="border-border flex flex-col rounded-2xl border p-4">
                  <p className="font-display text-lg font-semibold">Premier {LEVEL_NAME[c.tier]}</p>
                  <p className="text-muted-foreground text-sm">{visibility(t, c.tier)}</p>
                  <p className="font-display mt-3 text-3xl font-semibold tracking-tight tabular-nums">
                    {moneyLabel(c.price_cents, c.currency)}
                  </p>
                  <p className="text-muted-foreground text-sm">
                    {c.days >= 365 && c.days <= 366 ? t("premier.perYear") : t("premier.forDays", { count: c.days })}
                  </p>
                </li>
              ))}
            </ul>
            <p className="text-muted-foreground mt-3 text-sm">{t("premier.catalogNote")}</p>
          </div>
        ) : null}

        {shop ? (
          <PlanActions
            placeId={placeId}
            shop={shop}
            editor={data.role === "editor"}
            polling={polling}
            gaveUp={gaveUp}
          />
        ) : null}

        {data.upgrades.length > 0 ? (
          <div className="border-border border-t">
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
          </div>
        ) : (
          <p className="text-muted-foreground border-border border-t px-5 py-4 text-sm sm:px-6">
            {shop ? t("premier.noUpgradeShop") : t("premier.noUpgrade")}
          </p>
        )}
      </Card>
    </div>
  );
}

/** The owner's plan cards, or the editor's one line; the purchase just
 *  returned from Checkout; the no-refunds line under the plans. */
function PlanActions({
  placeId,
  shop,
  editor,
  polling,
  gaveUp,
}: {
  placeId: string;
  shop: PremierShop;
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

  function onType(raw: string) {
    const code = asCode(raw);
    // A space or a lower-case twin of the same code changes nothing.
    if (code === typed) return;
    setTyped(code);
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

  // A reader the server refuses every plan as owner_only (an editor, or a
  // seat that may not buy) reads one line and no button.
  const ownerOnly = editor || (shop.packs.length > 0 && shop.packs.every((p) => p.code === "owner_only"));
  const offered = shop.packs.filter((p) => p.available);
  const refused = shop.packs.filter((p) => !p.available && p.code && p.code !== "owner_only" && p.code !== "downgrade" && REFUSED.has(p.code));
  // Pro then Max, whichever the server offers or refuses.
  const plans = [...offered, ...refused].sort((a, b) => a.tier - b.tier);

  const showCode = shop.partner_codes && offered.length > 0;
  const withCode = showCode && codeState.kind === "ok";
  // A typed code that is unchecked or wrong never reaches Stripe.
  const codeBlocks = showCode && typed !== "" && codeState.kind !== "ok";

  async function buy(tier: 1 | 2) {
    if (codeBlocks) return;
    setBusy(tier);
    setError(null);
    const code = withCode && codeState.kind === "ok" ? codeState.code : null;
    const res = await startPremier(placeId, tier, `${window.location.origin}/places/${placeId}/premier`, code);
    if (res.ok) {
      window.location.assign(res.data.url);
      return;
    }
    setBusy(null);
    // The start checks the code again: a refusal there is the field's word.
    // The code's not-found is code_not_found (MESITA-5893); not_found is the place's.
    if (res.code === "code_not_found" || res.code === "expired" || res.code === "own_code") {
      setCodeState({ kind: "bad", message: res.error });
      return;
    }
    setError(res.code && REFUSED.has(res.code) ? t(`premier.refused.${res.code}`) : res.error);
  }

  const purchase = shop.purchase;
  // The configured no-refunds line in the reader's language; English when the
  // catalog has no Spanish twin or the reader is in another language.
  const noRefund = shop.no_refund ? (language === "es-MX" && shop.no_refund.es ? shop.no_refund.es : shop.no_refund.en) : "";

  return (
    <div className="border-border border-t px-5 py-4 sm:px-6">
      {purchase ? (
        <p className="bg-muted/60 mb-4 rounded-xl px-3.5 py-2.5 text-sm font-medium" role="status" aria-live="polite">
          {purchase.line}
          {polling ? ` · ${t("premier.checking")}` : null}
          {gaveUp ? ` · ${t("premier.gaveUp")}` : null}
        </p>
      ) : purchase === null ? (
        <p className="text-muted-foreground bg-muted/60 mb-4 rounded-xl px-3.5 py-2.5 text-sm" role="status">
          {t("premier.notYours")}
        </p>
      ) : null}

      {ownerOnly ? (
        <p className="text-muted-foreground flex items-start gap-2 text-sm">
          <LockSimpleIcon size={16} weight="bold" className="mt-0.5 shrink-0" aria-hidden />
          <span>{t("premier.ownerOnly")}</span>
        </p>
      ) : (
        <>
          {showCode ? (
            <PartnerCodeField
              value={typed}
              state={codeState}
              disabled={busy !== null || polling}
              onChange={onType}
            />
          ) : null}
          {plans.length > 0 ? (
            <ul className="grid gap-3 sm:grid-cols-2">
              {plans.map((p) => {
                const tier = levelOf(p.tier);
                if (!p.available) {
                  return (
                    <li key={`${p.tier}-${p.kind ?? "new"}-${p.available}`} className="border-border flex flex-col rounded-2xl border p-4">
                      <p className="font-display text-lg font-semibold">Premier {LEVEL_NAME[p.tier]}</p>
                      <p className="text-muted-foreground text-sm">{visibility(t, tier)}</p>
                      <p className="text-muted-foreground mt-3 text-sm">{t(`premier.refused.${p.code}`)}</p>
                    </li>
                  );
                }
                const { action, period, until } = packLabel(t, p, language);
                const coded = withCode && typeof p.with_code_cents === "number";
                return (
                  <li key={`${p.tier}-${p.kind ?? "new"}-${p.available}`} className="border-border flex flex-col rounded-2xl border p-4">
                    <p className="font-display text-lg font-semibold">Premier {LEVEL_NAME[p.tier]}</p>
                    <p className="text-muted-foreground text-sm">{visibility(t, tier)}</p>
                    <p className="mt-3 flex flex-wrap items-baseline gap-x-2">
                      <span className="font-display text-3xl font-semibold tracking-tight tabular-nums">
                        {moneyLabel(coded ? (p.with_code_cents as number) : p.price_cents, p.currency)}
                      </span>
                      {coded ? (
                        <span className="text-muted-foreground text-sm tabular-nums line-through">
                          {moneyLabel(p.price_cents, p.currency)}
                        </span>
                      ) : null}
                    </p>
                    <p className="text-muted-foreground text-sm">{period}</p>
                    {until ? (
                      <p className="text-muted-foreground text-sm tabular-nums">{t("premier.until", { date: until })}</p>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => buy(p.tier)}
                      disabled={busy !== null || polling || codeBlocks}
                      className={cn(CTA_BUTTON_CLASS, "mt-4 h-11 w-full justify-center disabled:opacity-60")}
                    >
                      {busy === p.tier ? "Opening checkout…" : action}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {error ? <p className={`${ERROR_BOX_CLASS} mt-3`} role="alert">{error}</p> : null}
          {noRefund ? <p className="text-muted-foreground mt-3 text-xs">{noRefund}</p> : null}
        </>
      )}
    </div>
  );
}

/** The optional Partner code: capitals as typed, then a tick and the
 *  discount, or the server's sentence for what is wrong. */
function PartnerCodeField({
  value,
  state,
  disabled,
  onChange,
}: {
  value: string;
  state: CodeState;
  disabled: boolean;
  onChange: (v: string) => void;
}) {
  const t = useT();
  const bad = state.kind === "bad";
  return (
    <div className="mb-4 flex flex-col gap-1.5 sm:max-w-xs">
      <label htmlFor="partner-code" className="text-sm font-medium">
        Referral code <span className="text-muted-foreground font-normal">(optional)</span>
      </label>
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
        className={cn(INPUT_BASE, "h-11 px-3.5 font-mono text-base tracking-wider uppercase sm:text-sm", bad && "border-destructive/60")}
      />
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
