"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { clockTime } from "@mesita/place-profile/lib/money";
import { Button } from "@/components/ui/button";
import { EFError } from "@/lib/api/_invoke";
import { apiGetTab, type GuestTab, type TabRead, tabOutcome } from "@/lib/api/tab";
import { money, type PayPlace } from "@/lib/api/wallet";
import { cn } from "@/lib/utils";
import { Z_PAID_SCREEN } from "@/lib/z-index";
import { useT } from "@/i18n/useT";
import { GuestPayLoading } from "./GuestPayLoading";
import { GuestTabView } from "./GuestTabView";
import { LiveClock } from "./LiveClock";
import { QUIET_BUTTON_CLASS } from "./pay-common";

// A BILL BY ITS ID, at /pay/bill/<id>: the waiter-led flow's receipt
// (PayCodeScreen opens it once a bill is paid, MESITA-4823) and an open
// visit's row in Tickets. A guest's own payment is GuestTabView; anything
// else is shown as it ended: paid (green), expired or cancelled.
//
// MESITA-5238 deleted the guest-led tab flow this screen used to run (the
// waiter scanned a tab QR, the guest split, joined, paid cash; MESITA-3564,
// 3695): no screen opens, splits or pays a tab any more.
//
// No websocket: the screen re-reads the tab (consumer-bill-get) every
// 1.5 s, 5 s after a minute without a change, 10 s after five; it stops
// while the page is hidden and once the tab is final, and reads once on
// coming back.

const FAST_MS = 1_500;
const MID_MS = 5_000;
const SLOW_MS = 10_000;

export type TabStart = { kind: "tab"; tabId: string };

export function TabView({
  start,
  getSupabase,
  onDone,
  onPayAgain,
  placeFor,
  registerBack,
  registerClose,
}: {
  start: TabStart;
  getSupabase: () => Parameters<typeof apiGetTab>[0];
  /** MESITA-3709: a guest tab ends back on the form at its place. */
  onPayAgain?: (placeId: string) => void;
  /** MESITA-3861: the place's row in the Pay list (its photo), if loaded. */
  placeFor?: (placeId: string) => PayPlace | null;
  onDone: () => void;
  /** The header's back arrow asks this first. */
  registerBack?: (back: (() => boolean) | null) => void;
  /** The header's X in place of Back (MESITA-3880, the guest's Confirm). */
  registerClose?: (close: (() => void) | null) => void;
}) {
  const t = useT();
  const tabId = start.tabId;
  const [tab, setTab] = useState<GuestTab | null>(null);
  const [gone, setGone] = useState(false);
  const [openFailed, setOpenFailed] = useState(false);
  const lastChange = useRef({ at: 0, key: "" });

  function take(r: TabRead) {
    setTab(r.tab);
  }

  useEffect(() => {
    let cancelled = false;
    void apiGetTab(getSupabase(), tabId)
      .then((r) => {
        if (!cancelled) take(r);
      })
      .catch((e) => {
        if (cancelled) return;
        if (e instanceof EFError && (e.status === 404 || e.status === 403)) setGone(true);
        else setOpenFailed(true);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const outcome = tab === null ? null : tabOutcome(tab);
  const final = outcome !== null;

  // The poll: a setTimeout chain, fast while things move, slower when they
  // don't; paused while hidden; stopped when the tab is final.
  useEffect(() => {
    if (!tabId || final || gone) return;
    if (!lastChange.current.at) lastChange.current.at = Date.now();
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = () =>
      apiGetTab(getSupabase(), tabId)
        .then((r) => {
          if (cancelled) return;
          const key = `${r.tab.ticket_status}|${r.tab.state}|${r.tab.updated_at}`;
          if (key !== lastChange.current.key) lastChange.current = { at: Date.now(), key };
          take(r);
        })
        .catch((e) => {
          if (cancelled) return;
          if (e instanceof EFError && (e.status === 404 || e.status === 403)) {
            setGone(true);
            return;
          }
        });
    const delay = () => {
      const quiet = Date.now() - lastChange.current.at;
      return quiet < 60_000 ? FAST_MS : quiet < 300_000 ? MID_MS : SLOW_MS;
    };
    const tick = () => {
      if (cancelled || document.hidden) return;
      void read().then(() => {
        if (!cancelled) timer = setTimeout(tick, delay());
      });
    };
    timer = setTimeout(tick, FAST_MS);
    const onVisible = () => {
      if (timer) clearTimeout(timer);
      timer = undefined;
      if (document.hidden) return;
      lastChange.current.at = Date.now();
      tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId, final, gone]);

  if (gone) {
    return (
      <Shell>
        <p className="border-border bg-card rounded-2xl border px-4 py-4 text-base font-semibold" role="status">
          {t("pay.tab.notYours")}
        </p>
        <Button size="lg" className="mt-auto w-full text-base font-semibold" onClick={onDone}>
          Done
        </Button>
      </Shell>
    );
  }

  if (openFailed && !tab) {
    return (
      <Shell>
        <p className="border-border bg-card rounded-2xl border px-4 py-4 text-base font-semibold" role="status">
          {t("pay.tab.openFailed")}
        </p>
        <Button
          size="lg"
          className="mt-auto w-full text-base font-semibold"
          onClick={() => {
            setOpenFailed(false);
            window.location.reload();
          }}
        >
          Try again
        </Button>
      </Shell>
    );
  }

  if (!tab) {
    return (
      <Shell>
        <GuestPayLoading />
      </Shell>
    );
  }

  // MESITA-3709: the guest's own payment has its own checklist screen.
  if (tab.origin === "guest") {
    return (
      <GuestTabView
        tab={tab}
        place={placeFor?.(tab.place.id) ?? null}
        getSupabase={getSupabase}
        onPayAgain={(placeId) => (onPayAgain ? onPayAgain(placeId) : onDone())}
        onDone={onDone}
        registerClose={registerClose}
        registerBack={registerBack}
      />
    );
  }

  if (outcome === "paid") return <PaidScreen tab={tab} onDone={onDone} />;

  // An old waiter tab that never closed.
  const placeName = tab.place.name ?? t("pay.offer.thisPlace");
  return (
    <Shell>
      <div className="border-border bg-card rounded-2xl border px-4 py-4" role="status">
        <p className="text-base font-semibold">{outcome === "expired" ? t("pay.tab.expired") : t("pay.tab.cancelled")}</p>
        <p className="text-muted-foreground mt-1 text-sm">{t("pay.tab.nothingPaidAt", { place: placeName })}</p>
      </div>
      <button type="button" className={cn(QUIET_BUTTON_CLASS, "mt-auto")} onClick={onDone}>
        Done
      </button>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-pay-tab>
      {children}
    </div>
  );
}

// ── 4. Paid ──────────────────────────────────────────────────────────────────

function PaidScreen({ tab, onDone }: { tab: GuestTab; onDone: () => void }) {
  const t = useT();
  const m = (c: number) => money(c, tab.currency);
  const cash = tab.cash_bill_cents + tab.cash_tip_cents;
  const tip = tab.cash_tip_cents;
  const total = tab.credit_cents + cash;
  const how = [
    tab.credit_cents > 0 ? t("pay.tab.inCredit", { amount: m(tab.credit_cents) }) : null,
    cash > 0 ? t("pay.tab.inCash", { amount: m(cash) }) : null,
  ].filter(Boolean).join(" · ");
  return (
    <div
      className={cn("fixed inset-0 flex flex-col items-center justify-center overflow-y-auto bg-green-700 px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] text-center text-white", Z_PAID_SCREEN)}
      role="status"
      data-pay-tab-paid
    >
      <CheckCircle2 className="h-24 w-24" aria-hidden strokeWidth={1.75} />
      <p className="mt-4 text-base font-semibold">{tab.paid_at ? `Paid · ${clockTime(tab.paid_at)}` : "Paid"}</p>
      <p className="mt-2 text-4xl font-semibold tabular-nums">{m(total)}</p>
      {tip > 0 ? (
        <p className="mt-1 text-sm text-white/80 tabular-nums">
          {t("pay.tab.plusTip", { bill: m(total - tip), tip: m(tip) })}
        </p>
      ) : null}
      {how ? <p className="mt-0.5 text-sm text-white/80 tabular-nums">{how}</p> : null}
      <p className="mt-4 text-base font-semibold">{tab.place.name ?? t("pay.code.aPlace")}</p>
      {tab.ticket ? <p className="mt-1 text-sm text-white/80">Ticket {tab.ticket}</p> : null}
      <LiveClock />
      <button
        type="button"
        onClick={onDone}
        className="mt-8 min-h-12 w-full rounded-2xl bg-white px-4 text-base font-semibold text-green-800 transition hover:bg-white/90"
      >
        Done
      </button>
    </div>
  );
}
