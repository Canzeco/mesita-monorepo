"use client";

// Me › Plan (/me/plan), the Mesita One screen. Top to bottom:
//
//   This month   "{used} of {cap} reservations used", a red "Limit reached"
//                pill at or over the cap, the bar, the reset day and, for a
//                Free guest at the cap, how many more Mesita One gives
//                (UsageCard).
//   Free         one white line: a ticket mark, its reservations per month,
//                "US$0" (FreeLine).
//   Mesita One   ProOffer's card: a pink band with the name and the price,
//                one row per perk, then the action the guest's plan calls
//                for — Upgrade to Mesita One (Free), Renews · Cancel Mesita
//                One (paid), Keep Mesita One (cancelled), or nothing (an
//                operator's grant, or a payment still processing).
//   Notices      a failed read with Try again, an error, or a notice (paid,
//                processing, won't renew). A payment still processing
//                rechecks on its own for a while, then offers Check again
//                (MESITA-6050).
//
// Before the read the same shape draws with no pill and no button. The
// numbers are lib/plan-perks.ts's, never a literal. The server decides it all
// (consumer-plan-get, -start-plan, -cancel-plan;
// supabase/functions/_shared/consumers/guest-plan.ts): Upgrade opens Stripe
// Checkout and comes back here with ?plan=<session>, which the read confirms.
//
// Plan copy never names Class, and Class copy never names a plan (MESITA-2553).

import { useEffect, useState } from "react";
import { Loader2, Ticket } from "lucide-react";

import { Button } from "@/components/ui/button";
import { MeScreen } from "@/components/consumer/me/MeScreen";
import { PLAN_ROWS } from "@/components/consumer/me/plan-words";
import { apiCancelPlan, apiGetPlan, type GuestPlanView } from "@/lib/api/plan";
import { PRO_RESERVATIONS_PER_MONTH } from "@/lib/plan-perks";
import { resetDay } from "@/lib/reset-day";
import { refusal, startUpgrade } from "@/lib/start-upgrade";
import { PRO_INK, ProOffer, UpgradeAction } from "./ProOffer";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { ERROR_BOX_CLASS, INFO_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { CurrentPill, ME_BUTTON_CLASS } from "./settings-rows";
import { useLocale, useT } from "@/i18n/useT";
import type { TFunction } from "i18next";

/** Free as one line above Pro (MESITA-4385; above and white since
 *  MESITA-4388): a ticket mark, the name with its Current pill, its monthly
 *  tickets and "$0". */
function FreeLine({ current }: { current: boolean }) {
  const words = PLAN_ROWS.free;
  const t = useT();
  return (
    <section
      aria-label={words.title}
      data-plan-row={words.title}
      className="border-border bg-card flex items-center gap-3 rounded-2xl border p-3.5"
    >
      <span className="bg-muted grid h-10 w-10 shrink-0 place-items-center rounded-xl">
        <Ticket className="text-muted-foreground h-5 w-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="text-lg leading-tight font-bold">
          {words.title}
          {current && <CurrentPill data-plan-current="" />}
        </h3>
        <p className="text-muted-foreground text-sm">
          {t(words.perk.key, { count: words.perk.count })}
        </p>
      </div>
      <span className="shrink-0 text-lg font-bold tabular-nums">
        {words.price}
      </span>
    </section>
  );
}

/** "{used} of {cap} … used"; over the cap (an operator's override, or a cap
 *  that fell) never more used than the cap allows, but "{used} … used ·
 *  limit {cap}" (MESITA-5007). */
function usedLine(t: TFunction, used: number, cap: number): string {
  return used > cap
    ? t("me.plan.usedOver", { used, cap })
    : t("me.plan.used", { used, cap });
}

/** This month's usage (MESITA-3899), the reason to upgrade, as its own card
 *  (MESITA-4385): "{used} of {cap} tickets used" with a red "Limit reached"
 *  pill at or over the cap, the bar (ink, red when full), then the reset
 *  day and, for a Free guest at or over the cap, how many more Pro gives
 *  this month in pink. A guest can be over the cap (tickets booked before it
 *  fell to 3), so the bar's value is clamped and the spoken text carries the
 *  true count (MESITA-4359, 9A). */
function UsageCard({ view }: { view: GuestPlanView | null }) {
  const t = useT();
  const locale = useLocale();
  const used = view?.used ?? 0;
  const cap = view?.cap ?? 0;
  const full = !!view && used >= cap;
  const ratio = view && cap > 0 ? Math.min(used / cap, 1) : full ? 1 : 0;
  const proMore =
    view?.plan === "free" && full ? PRO_RESERVATIONS_PER_MONTH - used : 0;
  return (
    <section
      className="border-border bg-card rounded-2xl border p-4"
      aria-label="This month"
      data-plan-usage
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold">
          {view ? usedLine(t, used, cap) : t("me.plan.thisMonth")}
        </p>
        {full && (
          <span className="bg-destructive/10 text-destructive type-meta shrink-0 rounded-full px-2 py-0.5 font-semibold">
            Limit reached
          </span>
        )}
      </div>
      <div
        role="progressbar"
        aria-label="Reservations used this month"
        aria-valuemin={0}
        aria-valuemax={cap}
        aria-valuenow={view ? Math.min(used, cap) : undefined}
        aria-valuetext={
          view
            ? `${usedLine(t, used, cap)}${full ? `, ${t("me.plan.limitReachedSpoken")}` : ""}`
            : undefined
        }
        className="bg-muted mt-3 h-2 overflow-hidden rounded-full"
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-300",
            full ? "bg-destructive" : "bg-foreground",
          )}
          style={{ width: `${ratio * 100}%` }}
        />
      </div>
      <p className="text-muted-foreground type-label mt-2">
        {t("me.plan.resets", { date: resetDay(undefined, locale) })}
        {proMore > 0 && (
          <>
            {" · "}
            <span className="font-semibold" style={PRO_INK}>
              {t("me.plan.proMore", { count: proMore })}
            </span>
          </>
        )}
      </p>
    </section>
  );
}

/** "Renews Dec 14" / "Ends Dec 14, …". With no paid-until date the line names
 *  the end of the month in its own words ("Renews at the end of the month"),
 *  never a date slot filled with a phrase (MESITA-6041). */
function periodLine(
  t: TFunction,
  locale: string,
  key: "renews" | "ends" | "wontRenew",
  iso: string | null,
): string {
  if (!iso) return t(`me.plan.${key}EndOfMonth`);
  const date = new Date(iso).toLocaleDateString(locale === "en" ? "en-US" : locale, {
    month: "short",
    day: "numeric",
  });
  return t(`me.plan.${key}`, { date });
}

/** A payment still processing is read again this often, this many times
 *  (about a minute), then the notice offers Check again (MESITA-6050). */
const PENDING_RECHECK_MS = 4_000;
const PENDING_RECHECKS = 15;

/** Checkout's return id (`?plan=cs_…`). It stays in the address until a read
 *  says paid or failed: nothing else ties the payment to the guest (no webhook). */
function sessionIdInUrl(): string | undefined {
  if (typeof window === "undefined") return undefined;
  return new URL(window.location.href).searchParams.get("plan") ?? undefined;
}

function clearSessionId() {
  const url = new URL(window.location.href);
  url.searchParams.delete("plan");
  window.history.replaceState(window.history.state, "", url.toString());
}

export function PlanModal({ fallback = false }: { fallback?: boolean }) {
  const getSupabase = useLazyBrowserSupabase();
  const t = useT();
  const locale = useLocale();
  const [view, setView] = useState<GuestPlanView | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [rechecks, setRechecks] = useState(0);

  useEffect(() => {
    if (fallback) return;
    let live = true;
    const sessionId = sessionIdInUrl();
    apiGetPlan(getSupabase(), sessionId).then(
      (v) => {
        if (!live) return;
        setView(v);
        setFailed(false);
        if (v.confirmed === "paid") {
          clearSessionId();
          setNotice(t("bookings.reserve.onMesitaOne"));
        } else if (v.confirmed === "pending")
          setNotice(t("bookings.reserve.paymentProcessing"));
        else if (v.confirmed === "failed") {
          clearSessionId();
          setNotice(null);
          // An old return link on a guest who pays for Pro says nothing.
          if (v.plan === "free")
            setError(t("bookings.reserve.paymentFailed"));
        } else if (sessionId && v.plan === "free") {
          setError(t("me.plan.checkFailed"));
        }
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [fallback, getSupabase, reload, t]);

  // Processing: each answer still pending waits, then reads again, until
  // the bound; the session id stays in the address, so each read asks
  // about the same payment.
  const pending = view?.confirmed === "pending";
  useEffect(() => {
    if (fallback || !pending || rechecks >= PENDING_RECHECKS) return;
    const timer = window.setTimeout(() => {
      setRechecks((n) => n + 1);
      setReload((n) => n + 1);
    }, PENDING_RECHECK_MS);
    return () => window.clearTimeout(timer);
  }, [fallback, pending, view, rechecks]);

  function checkAgain() {
    setRechecks(0);
    setReload((n) => n + 1);
  }

  // Back from Checkout out of the browser's back-forward cache: the page
  // keeps its memory, so the busy button would stay stuck. Unstick it and
  // re-read the plan, as useReservePlan does.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      setBusy(false);
      setReload((n) => n + 1);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  async function upgrade() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    // One money path with the reserve flow (lib/start-upgrade.ts); Me ›
    // Plan's return URL stays /me/plan.
    const res = await startUpgrade(
      getSupabase(),
      `${window.location.origin}${window.location.pathname}`,
    );
    if (res.kind === "redirect") {
      window.location.assign(res.url);
      return;
    }
    if (res.kind === "resumed") {
      setNotice(t("me.plan.willRenew"));
      setReload((n) => n + 1);
    } else if (res.kind === "already_pro") {
      setError(t("me.plan.alreadyPro"));
      setReload((n) => n + 1);
    } else {
      setError(res.message);
    }
    setBusy(false);
  }

  async function cancel() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiCancelPlan(getSupabase());
      setNotice(periodLine(t, locale, "wontRenew", res.paid_until));
      setReload((n) => n + 1);
    } catch (err) {
      setError(refusal(err, t("me.plan.cancelFailed")));
    }
    setBusy(false);
  }

  const plan = view?.plan ?? null;
  const paidPro = plan === "premium" && !view?.granted;

  /** Pro's button, the app's ink button, inside Pro's card (MESITA-4385: no
   *  footer band, so no white gap between the product and its action). */
  const proButton = (label: string, data: Record<string, string>) => (
    <Button
      size="lg"
      className={cn(ME_BUTTON_CLASS, "w-full")}
      onClick={upgrade}
      disabled={busy}
      {...data}
    >
      {busy && <Loader2 className="h-4 w-4 animate-spin" />}
      {label}
    </Button>
  );

  // What Pro's card ends with, by the guest's plan. An operator's grant
  // (granted) has nothing to buy and nothing to cancel.
  const proAction =
    // A payment still processing is never bought twice.
    plan === "free" && view?.confirmed === "pending" ? null : plan ===
      "free" ? (
      <UpgradeAction onUpgrade={upgrade} busy={busy} />
    ) : paidPro && view && !view.cancel_at_period_end ? (
      <p className="text-muted-foreground type-label">
        {periodLine(t, locale, "renews", view.paid_until)} ·{" "}
        <button
          type="button"
          onClick={cancel}
          disabled={busy}
          // A 44px tap target that keeps the line's height (MESITA-4359, 10A).
          className="text-foreground -my-3 inline-flex min-h-11 items-center font-semibold underline"
          data-plan-cancel=""
        >
          Cancel Mesita One
        </button>
      </p>
    ) : paidPro && view?.cancel_at_period_end ? (
      <div className="mt-1 flex flex-col gap-2">
        {proButton("Keep Mesita One", { "data-plan-keep": "" })}
        <p className="text-muted-foreground type-label text-center">
          {periodLine(t, locale, "ends", view.paid_until)}
        </p>
      </div>
    ) : null;

  // The month, then Free, then Mesita Pro (MESITA-4388, Pato: "free on top
  // of pro"). Before the read the same shape draws with no pill and
  // no button.
  return (
    <MeScreen title="Plan">
      <div className="flex flex-col gap-4">
        <UsageCard view={view} />
        <FreeLine current={plan === "free"} />
        <ProOffer current={plan === "premium"}>{proAction}</ProOffer>
      </div>

      <div className="mt-4 flex flex-col gap-3" aria-live="polite">
        {failed && (
          <div className={cn(ERROR_BOX_CLASS, "text-sm")} role="alert">
            {t("me.plan.loadFailed")}{" "}
            <button
              type="button"
              onClick={() => setReload((n) => n + 1)}
              className="font-semibold underline"
            >
              Try again
            </button>
          </div>
        )}
        {error && <p className={cn(ERROR_BOX_CLASS, "text-sm")}>{error}</p>}
        {notice && (
          <p className={cn(INFO_BOX_CLASS, "text-foreground text-sm")}>
            {notice}
            {pending && rechecks >= PENDING_RECHECKS && (
              <>
                {" "}
                <button
                  type="button"
                  onClick={checkAgain}
                  className="font-semibold underline"
                  data-plan-check-again=""
                >
                  Check again
                </button>
              </>
            )}
          </p>
        )}
      </div>
    </MeScreen>
  );
}
