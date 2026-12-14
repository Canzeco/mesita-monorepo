"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  CircleCheck,
  Loader2,
  Rocket,
  Store,
} from "lucide-react";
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
import { codeFromLink } from "@/lib/referral-code";
import { browserSupabase } from "@/lib/supabase/browser";

import { usePlaceCopy, type PlaceCopyKey } from "./copy";
import { PlaceSubpage } from "./PlaceSubpage";
import {
  businessHref,
  isMesitaPlaceId,
  placePath,
  placeUpgradePath,
} from "./place-links";

// UPGRADE, a page at /place/<slug>/upgrade (MESITA-6904, Pato 2026-12-14:
// an owner an influencer brings must be able to pay on the place's own web
// page). It sells one year of Mesita Premier for the place with no sign-in:
// the price, the dates, the refusals and the no-refund line are the server's
// (consumer-premier-anonymous-get); Continue opens Stripe Checkout
// (consumer-premier-anonymous-start) and Stripe returns here with ?refill=.
// A claimed place sells nothing here: its owner manages the plan in Mesita
// Business. The page is reached from the place's dots menu only.

const usd = (cents: number) =>
  `US$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;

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
}: {
  place: PlaceDetail;
  placeRef: string;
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
          <div className="border-border bg-card flex flex-col items-center gap-3 rounded-xl border px-4 py-8 text-center">
            <p className="text-foreground text-base font-semibold">
              {t("upgradeLoadFailed")}
            </p>
            <button
              type="button"
              onClick={() => {
                setState({ kind: "loading" });
                void load();
              }}
              className="text-foreground text-sm font-semibold underline underline-offset-4"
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
            reload={() => void load()}
          />
        ) : null}
      </div>
    </PlaceSubpage>
  );
}

/** The page once the read is in: the note from Stripe's return, the plan, and
 *  either the owner's box or the code field and Continue. Mounted in the
 *  browser only, so a code a referral link left is read on its first render. */
function UpgradeBody({
  place,
  placeRef,
  view,
  day,
  reload,
}: {
  place: PlaceDetail;
  placeRef: string;
  view: PremierView;
  day: (iso: string) => string;
  reload: () => void;
}) {
  const t = usePlaceCopy();
  const locale = usePlaceProfileLocale();
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [firstCode] = useState(() => codeFromLink());
  const pack = view.pack;
  // The code field's pricing: the one amount the server names.
  const pricing: AddPricing | null = pack
    ? {
        paid: true,
        priceCents: pack.priceCents,
        options: [],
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
    if (answer.code === "owner_only") {
      reload();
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

      <>
        <div className="flex flex-col gap-1">
          <p className="text-foreground text-xl font-bold">
            {t("upgradeLead")}
          </p>
          {!view.claimed ? (
            <p className="text-muted-foreground text-sm">
              {t("upgradeAnyone")}
            </p>
          ) : null}
        </div>

        <div
          className="border-border bg-card flex flex-col gap-3 rounded-xl border p-4"
          data-place-upgrade-plan
        >
          <div className="flex items-start gap-3">
            <span className="bg-muted flex h-9 w-9 shrink-0 items-center justify-center rounded-full">
              <Rocket className="h-5 w-5" strokeWidth={2} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-foreground text-base font-semibold">
                {t("upgradePlan")}
              </p>
              <p className="text-muted-foreground text-sm">
                {t("upgradePerk")}
              </p>
            </div>
          </div>
          {pack ? (
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span
                className="text-foreground text-3xl font-extrabold tracking-tight"
                data-place-upgrade-price
              >
                {usd(code.charge(pack.priceCents))}
              </span>
              {code.charge(pack.priceCents) !== pack.priceCents ? (
                <s className="text-muted-foreground text-base font-semibold">
                  {usd(pack.priceCents)}
                </s>
              ) : null}
              <span className="text-muted-foreground text-sm">
                {t("upgradeForYear")}
              </span>
            </p>
          ) : null}
          {view.level > 0 && view.until ? (
            <p className="text-muted-foreground text-sm">
              {t("upgradeNow", { date: day(view.until) })}
              {!view.claimed && pack?.available ? ` ${t("upgradeAfter")}` : ""}
            </p>
          ) : null}
        </div>

        {view.claimed ? (
          <div
            className="border-border bg-card flex flex-col gap-3 rounded-xl border p-4"
            data-place-upgrade-owner
          >
            <div className="flex items-start gap-3">
              <span className="bg-muted flex h-9 w-9 shrink-0 items-center justify-center rounded-full">
                <Store className="h-5 w-5" strokeWidth={2} aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-foreground text-base font-semibold">
                  {t("upgradeOwnerTitle")}
                </p>
                <p className="text-muted-foreground text-sm">
                  {t("upgradeOwnerLine")}
                </p>
              </div>
            </div>
            <a
              href={businessHref()}
              target="_blank"
              rel="noopener"
              className="border-border text-foreground hover:bg-muted inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border text-base font-semibold transition"
            >
              {t("upgradeOpenBusiness")}
              <ArrowUpRight className="h-4 w-4" aria-hidden />
            </a>
          </div>
        ) : pack && pack.available ? (
          <>
            {code.on ? (
              <CodeField code={code} listCents={pack.priceCents} usd={usd} />
            ) : null}
            <div className="flex flex-col gap-2">
              {error ? (
                <p
                  role="alert"
                  className="text-sm font-semibold text-[#b3131f]"
                >
                  {error}
                </p>
              ) : null}
              <button
                type="button"
                disabled={paying || code.checking}
                onClick={() => void pay()}
                className="inline-flex h-14 w-full shrink-0 items-center justify-center gap-2.5 rounded-full bg-[#940543] px-6 text-[17px] font-bold text-white transition outline-none hover:opacity-90 focus-visible:ring-2 disabled:opacity-50"
                data-place-upgrade-pay
              >
                {paying ? (
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
                ) : null}
                {t("upgradePay", { price: usd(code.charge(pack.priceCents)) })}
              </button>
              <p className="text-muted-foreground text-center text-sm">
                {t("upgradeStripe")}
              </p>
            </div>
          </>
        ) : (
          <p
            className="border-border bg-card text-muted-foreground rounded-xl border px-4 py-4 text-center text-sm"
            role="status"
          >
            {t(REFUSED[pack?.code ?? ""] ?? "upgradeClosed")}
          </p>
        )}

        {!view.claimed ? (
          <p className="text-muted-foreground text-xs leading-relaxed">
            {noRefund ?? t("upgradeNoRefund")} {t("upgradeTerms")}
          </p>
        ) : null}

        {purchase ? (
          <a
            href={placePath(placeRef)}
            className="text-foreground self-center text-sm font-semibold underline underline-offset-4"
          >
            {t("upgradeBackToPlace", { place: place.name })}
          </a>
        ) : null}
      </>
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
          ? "flex items-start gap-3 rounded-xl bg-[#eaf6ef] px-4 py-3 text-[#0b6b39]"
          : "border-border bg-card text-foreground flex items-start gap-3 rounded-xl border px-4 py-3"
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
        {title ? <p className="text-base font-bold">{title}</p> : null}
        <p className="text-sm">{line}</p>
      </div>
    </div>
  );
}
