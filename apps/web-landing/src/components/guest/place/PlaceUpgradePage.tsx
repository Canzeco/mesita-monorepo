"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, CircleCheck, Crown, Loader2 } from "lucide-react";
import { usePlaceProfileLocale, type PlaceDetail } from "@mesita/place-profile";

import {
  CodeField,
  useReferralCode,
} from "@/components/guest/create/CodeField";
import type { AddPricing } from "@/lib/api/add-place";
import {
  checkPremierCode,
  readPremier,
  startPremier,
  type PremierView,
} from "@/lib/api/premier";
import { isMesitaPlaceId } from "@/lib/place-route";
import { usdCents } from "@/lib/platform-prices";
import { codeFromLink } from "@/lib/referral-code";
import { browserSupabase } from "@/lib/supabase/browser";

import { PRIMARY_INK } from "../modal/parts";
import { usePlaceCopy, type PlaceCopyKey } from "./copy";
import { PlaceSubpage } from "./PlaceSubpage";
import { placePath, placeUpgradePath } from "./place-links";

// UPGRADE, a page at /place/<slug>/upgrade (MESITA-6904, Pato 2026-12-14:
// an owner an influencer brings must be able to pay on the place's own web
// page). It sells one year of Mesita Premier for the place with no sign-in:
// the price, the dates, the refusals and the no-refund line are the server's
// (consumer-premier-anonymous-get); Continue opens Stripe Checkout
// (consumer-premier-anonymous-start) and Stripe returns here with ?refill=.
// Any place is sold here, claimed or not (MESITA-6931, Pato 2026-12-14:
// "anyone can upgrade a place, even if they don't own the place"); a place
// with Premier running gets one more year after the current one; a claimed one
// first says it is already upgraded (MESITA-7144). The page is reached from
// the menu the Claim tile and the dots open. The look is the Design
// canvas's (MESITA-6949): a black hero, the price large, the perk as a check,
// a 52px black Continue (PRIMARY_INK).

/** Checkout's return is asked again while the purchase is still open. */
const POLL_MS = 2500;
const POLL_FOR_MS = 20_000;

/** The server's word for a pack it won't sell → the line under the card. */
const REFUSED: Record<string, PlaceCopyKey> = {
  in_progress: "upgradeBusy",
  slow_down: "upgradeSlow",
  cap_reached: "upgradeCap",
};

type State =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "ready"; view: PremierView };

export function PlaceUpgradePage({
  place,
  placeRef,
  sells = true,
}: {
  place: PlaceDetail;
  placeRef: string;
  /** False while Premier is off (MESITA-7724): only what became of a payment. */
  sells?: boolean;
}) {
  const t = usePlaceCopy();
  const locale = usePlaceProfileLocale();
  const [state, setState] = useState<State>({ kind: "loading" });
  /** The Checkout this browser came back from (?refill=), read once. */
  const session = useRef<string | null | undefined>(undefined);
  /** The newest read; an older one, or one after the page left, stops. */
  const run = useRef(0);

  const day = useCallback(
    (iso: string) =>
      new Date(iso).toLocaleDateString(locale, {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
    [locale],
  );

  const load = useCallback(async () => {
    const mine = ++run.current;
    // Past the effect's own turn, so no state is set while it runs.
    await Promise.resolve();
    if (mine !== run.current) return;
    if (!isMesitaPlaceId(place.id)) {
      setState({ kind: "failed" });
      return;
    }
    if (session.current === undefined) {
      const url = new URL(window.location.href);
      session.current = url.searchParams.get("refill");
      if (session.current) {
        // The Checkout's id leaves the address at once: a reload reads the page plain.
        url.searchParams.delete("refill");
        window.history.replaceState(
          window.history.state,
          "",
          url.pathname + url.search,
        );
      }
    }
    const started = Date.now();
    for (;;) {
      try {
        const view = await readPremier(
          browserSupabase(),
          place.id,
          session.current,
        );
        if (mine !== run.current) return;
        setState({ kind: "ready", view });
        const status = view.purchase?.status;
        if (
          (status !== "open" && status !== "paid") ||
          Date.now() - started > POLL_FOR_MS
        )
          return;
      } catch {
        if (mine !== run.current) return;
        setState((now) => (now.kind === "ready" ? now : { kind: "failed" }));
        return;
      }
      await new Promise((r) => setTimeout(r, POLL_MS));
      if (mine !== run.current) return;
    }
  }, [place.id]);

  useEffect(() => {
    const runs = run;
    const id = setTimeout(() => void load(), 0);
    return () => {
      clearTimeout(id);
      runs.current++;
    };
  }, [load]);

  const view = state.kind === "ready" ? state.view : null;

  return (
    <PlaceSubpage
      title={t("upgrade")}
      placeName={place.name}
      placeRef={placeRef}
    >
      <div
        className="mx-auto flex w-full max-w-[520px] flex-col gap-4 px-4 py-3"
        data-place-upgrade={state.kind}
      >
        {state.kind === "loading" ? (
          <div className="text-muted-foreground flex justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin" aria-hidden />
          </div>
        ) : null}

        {state.kind === "failed" ? (
          <div className="border-border bg-card rounded-ds-md flex flex-col items-center gap-3 border px-4 py-8 text-center">
            <p className="text-foreground text-base font-semibold">
              {t("upgradeLoadFailed")}
            </p>
            <button
              type="button"
              onClick={() => {
                setState({ kind: "loading" });
                void load();
              }}
              className="text-foreground text-[15px]/5 font-semibold underline underline-offset-4"
            >
              {t("tryAgain")}
            </button>
          </div>
        ) : null}

        {view ? (
          <UpgradeBody
            place={place}
            placeRef={placeRef}
            view={view}
            day={day}
            sells={sells}
          />
        ) : null}
      </div>
    </PlaceSubpage>
  );
}

/** The page once the read is in: the note from Stripe's return, the plan, and
 *  the code field and Continue. Mounted in the
 *  browser only, so a code a referral link left is read on its first render. */
function UpgradeBody({
  place,
  placeRef,
  view,
  day,
  sells,
}: {
  place: PlaceDetail;
  placeRef: string;
  view: PremierView;
  day: (iso: string) => string;
  sells: boolean;
}) {
  const t = usePlaceCopy();
  const locale = usePlaceProfileLocale();
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** "Buy one more year" on the already-upgraded state: the plan again. */
  const [more, setMore] = useState(false);
  const [firstCode] = useState(() => codeFromLink());
  const pack = view.pack;
  // The code field's pricing: the one amount the server names.
  const pricing: AddPricing | null = pack
    ? {
        paid: true,
        priceCents: pack.priceCents,
        codesOn: view.codesOn,
      }
    : null;
  const code = useReferralCode(pricing, firstCode, (typed, lists) =>
    checkPremierCode(browserSupabase(), place.id, typed, lists),
  );

  const pay = async () => {
    if (!pack || paying) return;
    setError(null);
    setPaying(true);
    if (code.pending && code.on) {
      // A code typed but not applied: check it first, then press again.
      await code.apply();
      setPaying(false);
      return;
    }
    const answer = await startPremier(browserSupabase(), {
      placeId: place.id,
      returnUrl: `${window.location.origin}${placeUpgradePath(placeRef)}`,
      code: code.applied?.code ?? null,
    });
    if (answer.kind === "checkout") {
      window.location.assign(answer.url);
      return;
    }
    setPaying(false);
    if (answer.kind === "code") {
      code.reject(answer.message);
      return;
    }
    setError(t(REFUSED[answer.code ?? ""] ?? "upgradeStartFailed"));
  };

  const purchase = view.purchase ?? null;
  const noRefund =
    locale === "es-MX"
      ? view.noRefund?.es
      : locale === "en"
        ? view.noRefund?.en
        : null;

  // ALREADY UPGRADED (Pato, MESITA-7144): a claimed place with Premier running
  // says so, short. One more year, while the server sells it, stays a link
  // away. Back from Checkout the full page stays, with what became of it.
  if (view.claimed && view.level > 0 && !purchase && !more) {
    return (
      <div
        className="flex flex-col items-center gap-2 px-4 py-12 text-center"
        data-place-upgrade-already
      >
        <span className="rounded-ds-md bg-ds-fill text-ds-ink mb-2 flex size-14 items-center justify-center">
          <Crown className="size-7" strokeWidth={2} aria-hidden />
        </span>
        <p className="text-ds-ink text-[17px]/[22px] font-extrabold tracking-[-0.01em]">
          {t("upgradeAlreadyTitle")}
        </p>
        <p className="text-ds-muted max-w-[40ch] text-[15px] leading-relaxed">
          {view.until ? `${t("upgradeNow", { date: day(view.until) })} ` : ""}
          {t("upgradeAlready")}
        </p>
        {pack?.available ? (
          <button
            type="button"
            onClick={() => setMore(true)}
            className="text-ds-ink mt-2 text-[15px]/5 font-semibold underline underline-offset-4"
          >
            {t("upgradeMore")}
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <>
      {purchase ? (
        <PurchaseNote
          good={
            purchase.status === "granted" ||
            purchase.status === "paid" ||
            purchase.status === "open"
          }
          waiting={purchase.status === "paid" || purchase.status === "open"}
          title={
            purchase.status === "granted" || purchase.status === "paid"
              ? t("upgradePaidTitle")
              : null
          }
          line={
            purchase.status === "granted"
              ? purchase.endsAt
                ? t("upgradeGranted", {
                    place: place.name,
                    date: day(purchase.endsAt),
                  })
                : t("upgradeAdding", { place: place.name })
              : purchase.status === "paid" || purchase.status === "open"
                ? t("upgradeAdding", { place: place.name })
                : purchase.status === "expired"
                  ? t("upgradeExpired")
                  : purchase.status === "refund_needed"
                    ? t("upgradeRefundNeeded")
                    : t("upgradeRefunded")
          }
        />
      ) : null}

      {sells ? (
        <>
          <div
            className="rounded-ds-xl bg-ds-ink text-ds-on-dark flex flex-col gap-3 overflow-hidden p-5"
            data-place-upgrade-plan
          >
            <span className="bg-ds-paper/15 inline-flex items-center gap-2 self-start rounded-full px-3 py-1 text-[13px] font-bold">
              <Crown className="size-3.5" strokeWidth={2.2} aria-hidden />
              {t("upgradePlan")}
            </span>
            <p className="text-[28px] leading-[30px] font-extrabold tracking-[-0.02em]">
              {t("upgradeLead")}
            </p>
            <p className="text-ds-on-dark/85 text-[15px]">
              {t("upgradeAnyone")}
            </p>
          </div>

          {pack ? (
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span
                className="text-ds-ink text-[34px] font-extrabold tracking-[-0.03em]"
                data-place-upgrade-price
              >
                {usdCents(code.charge(pack.priceCents))}
              </span>
              {code.charge(pack.priceCents) !== pack.priceCents ? (
                <s className="text-ds-muted text-base font-semibold">
                  {usdCents(pack.priceCents)}
                </s>
              ) : null}
              <span className="text-ds-muted text-[15px]">
                {t("upgradeForYear")}
              </span>
            </p>
          ) : null}
          <ul className="flex flex-col gap-2">
            <li className="text-ds-ink flex items-start gap-3 text-[15px] leading-5">
              <Check
                className="text-ds-ink mt-0.5 size-4 shrink-0"
                strokeWidth={2.6}
                aria-hidden
              />
              {t("upgradePerk")}
            </li>
            {view.level > 0 && view.until ? (
              <li className="text-ds-ink flex items-start gap-3 text-[15px] leading-5">
                <Check
                  className="text-ds-ink mt-0.5 size-4 shrink-0"
                  strokeWidth={2.6}
                  aria-hidden
                />
                <span>
                  {t("upgradeNow", { date: day(view.until) })}
                  {pack?.available ? ` ${t("upgradeAfter")}` : ""}
                </span>
              </li>
            ) : null}
          </ul>

          {pack && pack.available ? (
            <>
              {code.on ? (
                <CodeField code={code} listCents={pack.priceCents} />
              ) : null}
              <div className="flex flex-col gap-2">
                {error ? (
                  <p
                    role="alert"
                    className="text-ds-danger text-[15px]/5 font-semibold"
                  >
                    {error}
                  </p>
                ) : null}
                <button
                  type="button"
                  disabled={paying || code.checking}
                  onClick={() => void pay()}
                  className={PRIMARY_INK}
                  data-place-upgrade-pay
                >
                  {paying ? (
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
                  ) : null}
                  {t("upgradePay", {
                    price: usdCents(code.charge(pack.priceCents)),
                  })}
                </button>
                <p className="text-ds-muted text-center text-[13px] leading-[18px]">
                  {t("upgradeStripe")}
                </p>
              </div>
            </>
          ) : (
            <p
              className="rounded-ds-lg bg-ds-fill text-ds-muted px-4 py-4 text-center text-[15px]/5"
              role="status"
            >
              {t(REFUSED[pack?.code ?? ""] ?? "upgradeClosed")}
            </p>
          )}

          <p className="text-ds-muted text-center text-[12px] leading-relaxed">
            {noRefund ?? t("upgradeNoRefund")} {t("upgradeTerms")}
          </p>

          {purchase ? (
            <a href={placePath(placeRef)} className={PRIMARY_INK}>
              {t("upgradeBackToPlace", { place: place.name })}
            </a>
          ) : null}
        </>
      ) : null}
    </>
  );
}

function PurchaseNote({
  good,
  waiting,
  title,
  line,
}: {
  good: boolean;
  waiting: boolean;
  title: string | null;
  line: string;
}) {
  return (
    <div
      role="status"
      className={
        good
          ? "rounded-ds-lg bg-ds-status-green text-ds-status-green-ink flex items-start gap-3 px-4 py-4"
          : "rounded-ds-lg bg-ds-fill text-ds-ink flex items-start gap-3 px-4 py-4"
      }
      data-place-upgrade-purchase
    >
      {waiting ? (
        <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin" aria-hidden />
      ) : good ? (
        <CircleCheck
          className="mt-0.5 h-5 w-5 shrink-0"
          strokeWidth={2.2}
          aria-hidden
        />
      ) : null}
      <div className="min-w-0 flex-1">
        {title ? (
          <p className="text-[17px]/[22px] font-extrabold tracking-[-0.01em]">
            {title}
          </p>
        ) : null}
        <p className="text-[15px]/5">{line}</p>
      </div>
    </div>
  );
}
