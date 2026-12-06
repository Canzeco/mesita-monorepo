"use client";

import { useEffect, useState } from "react";
import { PremierRosette } from "@mesita/place-profile";
import { BadgeCheck, ChevronRight, Loader2, Phone, Rocket } from "lucide-react";
import { EFError } from "@/lib/api/_invoke";
import { partnerRefusalOf } from "@/lib/api/partner-code";
import {
  PartnerCodeField,
  usePartnerCode,
  type PartnerCode,
} from "@/components/consumer/PartnerCodeField";
import {
  apiGetBoost,
  apiStartRefill,
  currentPlan,
  packPrice,
  placeNoRefund,
  planDate,
  planRows,
  refusedKey,
  runningEnd,
  samePack,
  suitePlanName,
  BOOST_TIERS,
  usd,
  type PlaceBoost,
  type RefillDays,
  type RefillPack,
  type TierRank,
} from "@/lib/api/boost";
import { businessClaimHref } from "@/lib/business-url";
import { MESITA_PHONE, MESITA_PHONE_TEL } from "@/lib/mesita-contact";
import type { PlaceDetail } from "@/lib/place-detail";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { useLocale, useT } from "@/i18n/useT";
import {
  ERROR_BOX_CLASS,
  INFO_BOX_CLASS,
  PRIMARY_BUTTON_CLASS,
  SHEET_TITLE_CLASS,
} from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

// THE UPGRADE SHEET'S BODY (MESITA-3168; Premier MESITA-2925; the place's fourth
// tab from MESITA-2861 until the sheet, MESITA-3201, see BoostSheet). A guest buys
// an Upgrade for an unclaimed place (MESITA-3175): one year of Premier 2X or Premier 5X
// (MESITA-3386; 3 months from MESITA-3203 until then), paid once, no renewal. Once the
// place is claimed only its owner may buy it (MESITA-5668: the start refuses everyone
// else `owner_only`); everyone else sees OwnerManaged and no Buy (MESITA-5730), from the
// place read's `can_upgrade` (MESITA-5694). The recurring Subscription is the Business app's.
//
// It reads top to bottom (MESITA-3257, Pato picked the rows and every line): who
// it's for, one spot for messages, one card with a row per plan in Business ›
// the plans' names (Mesita Free, Pro, Max, MESITA-3329; the perk is Premier: visibility
// and the yellow tag), the terms in small type, then the owner box. Buy and Now
// share one slot, and a reason a plan can't be bought stays in that plan's
// row. Every amount, date and refusal is the server's
// (consumer-premier-refill-get); nothing here computes money. Premier is
// paid ranking priority: it never verifies the place.
//
// EACH ROW IS A CATALOG CARD (Pato, MESITA-3336: "better design for this
// promotions"), the Promos tab's shape (MESITA-3326): a square face at the
// left (a grey rocket for Free, the black Premier rosette on gold for Pro and
// Max), the name, the perk line, and the price in bold, since the price is
// what a guest decides on; the button at the right.
//
// THE PLAN ROWS (MESITA-5747, behind genesis_premier_plans: the read's
// `plans`). The place's current plan with its end date, then only what the
// server sells next: a year of Pro or Max on Free, Max for the difference
// (same end date) and Renew on Pro, Renew on Max. Off, the three rows below.
//
// PREMIER COLOURS (Pato, MESITA-5166, gold since MESITA-5174: "premier is
// yellow now, not red"). The paid rows wear the `premier` tokens
// (globals.css), a step apart: Pro is the black seal on a soft gold face
// (`premier-soft`) with a gold Buy (`premier-strong`); Max is a white seal on
// the solid gold face (`premier`) with the strong yellow Buy (`premier-deep`),
// dark ink on both. The status band is `premier-soft`. A plan that can't be
// bought keeps the grey button, so "not now" never looks like a gold action.
//
// A PARTNER CODE (Genesis I2, MESITA-5761). On the plan rows, while partner
// codes are on and the guest is signed in, the one PartnerCodeField sits
// under the rows: a code the check answers ok turns each row's amount to the
// discounted one with the list price struck through beside it; a typed code
// not yet good keeps every button off. The start sends the code and checks
// it again; Stripe charges the start's amount.
//
// NEVER THE WRONG LINE (MESITA-5900). "Anyone can buy this" shows only once
// the read says nobody owns the place. A `can_upgrade: false` claims an owner
// only when the plans read says so too (owner "other", or every pack refused
// `owner_only`); a seat read that failed reads a neutral line. Before
// Checkout the page reads the plans again and opens Checkout only when the
// pack still has the amount on its button; otherwise the row shows the new
// one and the guest presses again. Every word is in the useT catalogs.

/** A Premier level as visibility, in words a guest gets at once (Pato,
 *  MESITA-3906: "Free: organic visibility, Pro: High visibility boost, Max: Max
 *  visibility boost", in place of 1X · 2X · 5X). 0 is where every place starts. */
const VISIBILITY: Record<number, string> = {
  0: "Organic visibility",
  1: "High visibility boost",
  2: "Max visibility boost",
};

const BOX_CLASS = "border-border bg-card overflow-hidden rounded-xl border";
const ROW_CLASS = "flex items-center gap-3 p-3";
/** A plan's face: 56px square. No level badge on its corner since
 *  MESITA-3374 (Pato: "this feels redundant"): the perk line says the
 *  level once. */
const FACE_CLASS =
  "relative flex h-14 w-14 shrink-0 items-center justify-center rounded-lg";
/** One width for Buy and Now, so the column reads as one edge. */
const SLOT_CLASS = "w-[76px] shrink-0";

/** Each paid plan's Buy, by rank: Pro gold, Max strong yellow, dark ink on
 *  both (MESITA-5174; red until then, MESITA-5166). */
const BUY_CLASS: Record<number, string> = {
  1: "bg-premier-strong text-premier-foreground",
  2: "bg-premier-deep text-premier-foreground",
};

/** Who gave refill days, by the catalog's word (`upgrade.origin.*`). */
const ORIGIN: Record<RefillDays["source"], string> = {
  admin: "Added by Mesita",
  purchase: "Bought by a guest",
};

type T = ReturnType<typeof useT>;

/** Two reads ask the same money of the same pack: amount, currency, kind,
 *  end date and whether it is for sale. */
export function BoostPane({
  place,
  boost: read,
  loading,
  failed,
  onRetry,
}: {
  place: PlaceDetail;
  boost: PlaceBoost | null;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
}) {
  const getSupabase = useLazyBrowserSupabase();
  const t = useT();
  const locale = useLocale();
  const [starting, setStarting] = useState<TierRank | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  // The read taken on a press whose pack had moved (MESITA-5900): shown in
  // place of the hook's read until the hook brings a newer one.
  const [reread, setReread] = useState<{
    base: PlaceBoost | null;
    data: PlaceBoost;
  } | null>(null);
  const boost = reread && reread.base === read ? reread.data : read;
  // Back from Stripe Checkout out of the browser's back-forward cache: the
  // page keeps its memory, so Buy would spin for good. Unstick it
  // (MESITA-6054, as useReservePlan does).
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) setStarting(null);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);
  // The partner code, on the plan rows for a signed-in guest (MESITA-5761).
  const partner = usePartnerCode({
    enabled: boost?.plans === true && boost.signed_in && place.can_upgrade !== false,
    placeId: place.id,
    // Each plan's amount, priced by the server's check (MESITA-5894).
    listCents: (boost?.packs ?? []).map((p) => p.price_cents),
  });

  // SOMEONE ELSE'S PLACE (MESITA-5730): opened by its address on a claimed
  // place by anyone but the owner, signed in or out. One plain state, no Buy.
  // `can_upgrade: false` is also what a failed seat read answers, so the
  // owner is claimed only when the plans read agrees (MESITA-5900).
  if (place.can_upgrade === false) {
    if (boost && ownerManaged(boost)) return <OwnerManaged />;
    if (!boost && loading && !failed)
      return (
        <div className="flex justify-center py-16" aria-busy>
          <Loader2
            className="text-muted-foreground h-6 w-6 animate-spin"
            aria-hidden
          />
        </div>
      );
    return <PlansUnknown />;
  }

  // "Anyone can buy this" only once the read says nobody owns the place.
  const unowned = boost?.owner === "none";
  const packs = boost?.packs ?? [];
  const level = loading || !boost ? null : boost.level;
  // genesis_premier_plans on (MESITA-5747): the current plan and only what
  // can be bought next. Off, or before the first read, the page from before.
  const plans = boost?.plans === true;
  const messages = loading || plans ? [] : statusLines(boost, t, locale);
  if (boost && !boost.signed_in) messages.push(t("upgrade.signIn"));

  async function start(tier: TierRank) {
    if (starting) return;
    setStarting(tier);
    setStartError(null);
    try {
      // THE AMOUNT ON THE BUTTON IS THE AMOUNT CHARGED (MESITA-5900): the
      // start prices the pack again on the press (an upgrade's difference
      // moves with each day), so the page reads it again first and opens
      // Checkout only when nothing moved; otherwise the row shows the new
      // amount and the guest presses again.
      const shown = boost?.packs.find((p) => p.tier === tier);
      const fresh = await apiGetBoost(getSupabase(), place.id);
      const next = fresh.packs.find((p) => p.tier === tier);
      if (!samePack(shown, next)) {
        setReread({ base: read, data: fresh });
        setStartError(
          next?.available
            ? t("upgrade.priceChanged", {
                price: packPrice({
                  price_cents: partner.charge(next.price_cents),
                  currency: next.currency,
                }),
              })
            : refusedText(t, next?.code),
        );
        setStarting(null);
        return;
      }
      const res = await apiStartRefill(getSupabase(), {
        placeId: place.id,
        tier,
        returnUrl: `${window.location.origin}${window.location.pathname}`,
        // A code the check answered ok; the start checks it again.
        partnerCode: plans ? (partner.applied?.code ?? null) : null,
      });
      window.location.assign(res.url);
    } catch (err) {
      // The start refused the code itself: the field says why.
      const refused = partnerRefusalOf(err);
      if (refused) {
        partner.refuse(refused.status, refused.message);
        setStarting(null);
        return;
      }
      setStartError(refusal(t, err));
      setStarting(null);
    }
  }

  return (
    <section className="mt-5 flex flex-col gap-3">
      {/* "Anyone can buy this" only once the read says nobody owns the
          place: on a claimed one, and while the read is out, the first
          sentence alone. */}
      <p className="text-muted-foreground text-sm">
        {unowned
          ? `${t("upgrade.lead")} ${t("upgrade.anyone")}`
          : t("upgrade.lead")}
      </p>

      <div className="flex flex-col gap-2 empty:hidden" aria-live="polite">
        {failed && (
          <div className={cn(ERROR_BOX_CLASS, "text-sm")} role="alert">
            {t("upgrade.loadFailed")}{" "}
            <button
              type="button"
              onClick={onRetry}
              className="font-semibold underline"
            >
              {t("upgrade.tryAgain")}
            </button>
          </div>
        )}
        {startError ? (
          <p className={cn(ERROR_BOX_CLASS, "text-sm")}>{startError}</p>
        ) : null}
        {messages.map((line) => (
          <p
            key={line}
            className={cn(
              INFO_BOX_CLASS,
              "bg-premier-soft text-premier-soft-foreground flex items-center gap-2 text-sm",
            )}
          >
            <PremierRosette className="h-4 w-4" fill="#141414" decorative />
            {line}
          </p>
        ))}
      </div>

      {plans && boost ? (
        <PlanRows
          boost={boost}
          disabled={loading || starting !== null || !boost.signed_in}
          starting={starting}
          onStart={(tier) => void start(tier)}
          partner={partner}
        />
      ) : (
        <>
          <div className={cn(BOX_CLASS, "divide-border divide-y")}>
            <div className={ROW_CLASS}>
              <PlanFace rank={0} />
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold">{suitePlanName(0)}</p>
                <p className="text-muted-foreground">{perk(t, 0)}</p>
                <p className="font-semibold tabular-nums">{usd(0)}</p>
              </div>
              {level === 0 ? (
                <span
                  className={cn(
                    SLOT_CLASS,
                    "bg-muted text-muted-foreground flex h-11 items-center justify-center rounded-lg text-sm font-semibold",
                  )}
                >
                  {t("upgrade.now")}
                </span>
              ) : null}
            </div>
            {BOOST_TIERS.map((tier) => {
              const p = packs.find((x) => x.tier === tier.rank);
              const off = !loading && !!p && !p.available;
              const reason = loading ? null : packReason(t, p);
              const name = suitePlanName(tier.rank);
              return (
                <div key={tier.rank} className={ROW_CLASS}>
                  <PlanFace rank={tier.rank} />
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="font-semibold">{name}</p>
                    {/* Words alone (MESITA-3374): the face already wears the
                    rosette, so the line does not repeat it. */}
                    <p className="text-muted-foreground">
                      {`${perk(t, tier.rank)}, ${t("upgrade.yellowTag")}`}
                    </p>
                    <p className="font-semibold tabular-nums">
                      {p ? (
                        t("upgrade.forOneYear", { price: usd(p.price_cents) })
                      ) : (
                        <span className="bg-muted inline-block h-3.5 w-24 rounded align-middle" />
                      )}
                    </p>
                    {reason ? (
                      <p className="text-foreground mt-1">{reason}</p>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => void start(tier.rank)}
                    disabled={
                      loading ||
                      !p ||
                      off ||
                      starting !== null ||
                      !boost?.signed_in
                    }
                    aria-label={
                      p
                        ? t("upgrade.buyLabel", {
                            plan: name,
                            perk: perk(t, tier.rank),
                            price: usd(p.price_cents),
                          })
                        : undefined
                    }
                    className={cn(
                      PRIMARY_BUTTON_CLASS,
                      SLOT_CLASS,
                      "h-11",
                      off
                        ? "bg-muted text-muted-foreground"
                        : BUY_CLASS[tier.rank],
                    )}
                  >
                    {starting === tier.rank ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    ) : (
                      t("upgrade.buy")
                    )}
                  </button>
                </div>
              );
            })}
          </div>

          <p className="text-muted-foreground text-xs leading-relaxed">
            {t("upgrade.yearTerms")}
          </p>
        </>
      )}

      {boost ? <OwnerBox place={place} owner={boost.owner ?? "none"} /> : null}
    </section>
  );
}

/** A plan's face: a grey rocket for Free, the tag's black seal on soft gold
 *  for Pro and on the tag's gold for Max, its check gold (MESITA-5174). Decorative: the row's
 *  text says the level. */
function PlanFace({ rank }: { rank: number }) {
  return (
    <span
      className={cn(
        FACE_CLASS,
        rank === 0 && "bg-muted text-muted-foreground",
        rank === 1 && "bg-premier-soft",
        rank >= 2 && "bg-premier text-premier-foreground",
      )}
      aria-hidden
    >
      {rank === 0 ? (
        <Rocket className="h-6 w-6" strokeWidth={1.75} />
      ) : rank === 1 ? (
        <PremierRosette className="h-7 w-7" fill="#141414" decorative />
      ) : (
        <PremierRosette
          className="h-7 w-7"
          fill="currentColor"
          check="var(--premier)"
          decorative
        />
      )}
    </span>
  );
}

/** THE PLAN ROWS (Pato, 2026-12-04, MESITA-5747: "no friction and no way to
 *  pay twice for the same thing"). The place's plan first, with its end
 *  date; then only what the server sells next (planRows): Pro and Max for a
 *  year on Free, Max for the difference and a renewal on Pro, a renewal on
 *  Max. A pack the server refuses is its row with one line saying why and
 *  no button. Every amount, currency and date is the server's; the terms are
 *  the no-refunds line from configuration (MESITA-5670) and the two fixed
 *  facts, in the guest's language. */
function PlanRows({
  boost,
  disabled,
  starting,
  onStart,
  partner,
}: {
  boost: PlaceBoost;
  disabled: boolean;
  starting: TierRank | null;
  onStart: (tier: TierRank) => void;
  partner: PartnerCode;
}) {
  const t = useT();
  const locale = useLocale();
  const current = currentPlan(boost);
  const level = current?.tier ?? boost.level;
  const rows = planRows(boost);
  const perkOf = (rank: number) => perk(t, rank);
  return (
    <>
      <div className={cn(BOX_CLASS, "divide-border divide-y")}>
        <div className={ROW_CLASS}>
          <PlanFace rank={level} />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-semibold">{suitePlanName(level)}</p>
            <p className="text-muted-foreground">
              {level === 0
                ? perkOf(0)
                : `${t("upgrade.yourPlan")} · ${perkOf(level)}`}
            </p>
            <p className="font-semibold tabular-nums">
              {current
                ? t("upgrade.until", {
                    date: planDate(current.ends_at, locale),
                  })
                : level === 0
                  ? usd(0)
                  : null}
            </p>
          </div>
          <span
            className={cn(
              SLOT_CLASS,
              "bg-muted text-muted-foreground flex h-11 items-center justify-center rounded-lg text-sm font-semibold",
            )}
          >
            {t("upgrade.now")}
          </span>
        </div>
        {rows.map((row) => {
          const { tier, kind, pack } = row;
          const name = suitePlanName(tier);
          const listPrice = packPrice(pack);
          // With a partner code: what Checkout charges, the list struck beside it.
          const price = packPrice({
            price_cents: partner.charge(pack.price_cents),
            currency: pack.currency,
          });
          const ends = pack.ends_at ? planDate(pack.ends_at, locale) : null;
          const title =
            kind === "upgrade"
              ? t("upgrade.upgradeTo", { plan: name })
              : kind === "renew"
                ? t("upgrade.renew", { plan: name })
                : name;
          const detail =
            kind === "upgrade"
              ? `${perkOf(tier)}. ${t("upgrade.differenceOnly")}`
              : kind === "renew"
                ? t("upgrade.renewAfter")
                : `${perkOf(tier)}, ${t("upgrade.yellowTag")}`;
          const amount = !row.buyable
            ? null
            : kind === "new"
              ? t("upgrade.forOneYear", { price })
              : ends
                ? t("upgrade.priceEnds", { price, date: ends })
                : price;
          const reason = row.buyable ? null : refusedText(t, pack.code);
          const action =
            kind === "upgrade"
              ? t("upgrade.upgrade")
              : kind === "renew"
                ? t("upgrade.renewButton")
                : t("upgrade.buy");
          return (
            <div key={tier} className={ROW_CLASS}>
              <PlanFace rank={tier} />
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold">{title}</p>
                <p className="text-muted-foreground">{detail}</p>
                {amount ? (
                  <p className="font-semibold tabular-nums">
                    {price !== listPrice ? (
                      <>
                        <s
                          className="text-muted-foreground font-normal"
                          data-partner-code-list
                        >
                          {listPrice}
                        </s>{" "}
                      </>
                    ) : null}
                    {amount}
                  </p>
                ) : null}
                {reason ? (
                  <p className="text-foreground mt-1">{reason}</p>
                ) : null}
              </div>
              {row.buyable ? (
                <button
                  type="button"
                  onClick={() => onStart(tier)}
                  disabled={disabled || partner.blocking}
                  aria-label={`${title}, ${amount ?? price}`}
                  className={cn(
                    PRIMARY_BUTTON_CLASS,
                    SLOT_CLASS,
                    "h-11",
                    BUY_CLASS[tier],
                  )}
                >
                  {starting === tier ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    action
                  )}
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      {boost.signed_in && rows.some((r) => r.buyable) ? (
        <PartnerCodeField state={partner} disabled={starting !== null} />
      ) : null}

      <p className="text-muted-foreground text-xs leading-relaxed">
        {placeNoRefund(boost.no_refund, locale)} {t("upgrade.terms")}
      </p>
    </>
  );
}

/** A Premier level as visibility, in the guest's language. */
function perk(t: T, rank: number): string {
  return t(`upgrade.perk.${rank}`, { defaultValue: VISIBILITY[rank] });
}

/** A refused pack's one line, in the guest's language; English is the
 *  server's word (START_REFUSED). */
function refusedText(t: T, code: string | null | undefined): string {
  const { key, defaultValue } = refusedKey(code);
  return t(key, { defaultValue });
}

/** Why this plan can't be bought, or what buying it will do: the server's words. */
function packReason(t: T, p: RefillPack | undefined): string | null {
  if (!p) return null;
  if (!p.available) return refusedText(t, p.code);
  return p.notice ? `${p.notice}.` : null;
}

/** The plans read agrees the place has an owner who is not this viewer:
 *  someone else owns it, or the server refuses every pack `owner_only`. */
function ownerManaged(boost: PlaceBoost): boolean {
  return (
    boost.owner === "other" ||
    (boost.packs.length > 0 &&
      boost.packs.every((p) => p.code === "owner_only"))
  );
}

/** Who runs the place, small, under the terms (Pato, MESITA-3336: "a box
 *  below: is this business yours??? below in small"; MESITA-3203's bigger
 *  box left the sheet in MESITA-3329 "for clarity"). The claim door lands an
 *  owner on the place and lets anyone else claim it. */
function OwnerBox({
  place,
  owner,
}: {
  place: PlaceDetail;
  owner: NonNullable<PlaceBoost["owner"]>;
}) {
  const t = useT();
  const other = owner === "other";
  const Icon = other ? Phone : ChevronRight;
  return (
    <a
      href={other ? MESITA_PHONE_TEL : businessClaimHref(place.id)}
      {...(other ? {} : { target: "_blank", rel: "noopener" })}
      className={cn(BOX_CLASS, "flex items-center gap-3 px-3 py-2.5")}
    >
      <span className="min-w-0 flex-1 text-xs">
        <span className="text-foreground block font-semibold">
          {other
            ? t("upgrade.ownerBox.otherTitle")
            : owner === "you"
              ? t("upgrade.ownerBox.youTitle")
              : t("upgrade.ownerBox.noneTitle")}
        </span>
        <span className="text-muted-foreground block">
          {other
            ? t("upgrade.ownerBox.otherLine", { phone: MESITA_PHONE })
            : owner === "you"
              ? t("upgrade.ownerBox.youLine")
              : t("upgrade.ownerBox.noneLine")}
        </span>
      </span>
      <Icon className="text-muted-foreground h-4 w-4 shrink-0" aria-hidden />
    </a>
  );
}

/** A refused start in one line, from the server's code, in the guest's
 *  language; anything else is the page's own "Couldn't open checkout". */
function refusal(t: T, err: unknown): string {
  if (err instanceof EFError && err.code && refusedKey(err.code).key !== "upgrade.refused.other")
    return refusedText(t, err.code);
  return t("upgrade.startFailed");
}

/** What runs the place's level now, highest first, then what runs after it
 *  (the page with genesis_premier_plans off). Each tier's date is the end
 *  of its days running now (runningEnd), never a later grant's. */
function statusLines(
  boost: PlaceBoost | null,
  t: T,
  locale: string,
): string[] {
  if (!boost || boost.level === 0) return [];
  const lines: Array<{ tier: number; text: string }> = [];
  // Refill days, one line per tier: 5X runs first, then 2X.
  for (const tier of [2, 1]) {
    const rows = boost.refill.filter((r) => r.tier === tier);
    const ends = runningEnd(boost.refill, tier);
    if (rows.length === 0 || !ends) continue;
    const sources = [
      ...new Set(
        rows.map((r) =>
          t(`upgrade.origin.${r.source}`, { defaultValue: ORIGIN[r.source] }),
        ),
      ),
    ];
    lines.push({
      tier,
      text: `${t("upgrade.statusUntil", {
        plan: suitePlanName(tier),
        date: planDate(ends, locale),
      })} ${sources.join(". ")}.`,
    });
  }
  const sub = boost.subscription;
  if (sub) {
    lines.push({
      tier: sub.tier,
      text: t("upgrade.subscriptionPlan", { plan: suitePlanName(sub.tier) }),
    });
  }
  return lines.sort((x, y) => y.tier - x.tier).map((l) => l.text);
}

/** The Upgrade page when the place read said no but the plans read does not
 *  say who owns the place (MESITA-5900): the seat read failed, so nothing
 *  claims an owner and nothing is for sale. Try again reads the page anew. */
function PlansUnknown() {
  const t = useT();
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <span className="bg-muted text-foreground flex h-14 w-14 items-center justify-center rounded-xl">
        <BadgeCheck className="h-7 w-7" aria-hidden />
      </span>
      <h3 className={cn(SHEET_TITLE_CLASS, "mt-4")}>
        {t("upgrade.unknownTitle")}
      </h3>
      <p className="text-muted-foreground mt-1.5 max-w-[30ch] text-sm leading-relaxed">
        {t("upgrade.unknownLine")}
      </p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="mt-3 text-sm font-semibold underline"
      >
        {t("upgrade.tryAgain")}
      </button>
    </div>
  );
}

/** The Upgrade page on a claimed place, for anyone but its owner (Pato,
 *  2026-12-04, MESITA-5730): the owner manages the plan from the Business
 *  Console, so nothing is for sale here. The shape of BoostUnavailable. */
function OwnerManaged() {
  const t = useT();
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <span className="bg-muted text-foreground flex h-14 w-14 items-center justify-center rounded-xl">
        <BadgeCheck className="h-7 w-7" aria-hidden />
      </span>
      <h3 className={cn(SHEET_TITLE_CLASS, "mt-4")}>
        {t("upgrade.ownerManagesTitle")}
      </h3>
      <p className="text-muted-foreground mt-1.5 max-w-[30ch] text-sm leading-relaxed">
        {t("upgrade.ownerManagesLine")}
      </p>
    </div>
  );
}

/** The Upgrade sheet on a Google-only card (MESITA-2797): no Mesita row, so
 *  nothing to buy yet. */
export function BoostUnavailable() {
  const t = useT();
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <span className="bg-muted text-foreground flex h-14 w-14 items-center justify-center rounded-xl">
        <BadgeCheck className="h-7 w-7" aria-hidden />
      </span>
      <h3 className={cn(SHEET_TITLE_CLASS, "mt-4")}>
        {t("upgrade.unavailableTitle")}
      </h3>
      <p className="text-muted-foreground mt-1.5 max-w-[30ch] text-sm leading-relaxed">
        {t("upgrade.unavailableLine")}
      </p>
    </div>
  );
}
