"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { Check, Loader2, X, XCircle } from "lucide-react";
import { LocalDialog } from "@/components/consumer/overlay/LocalOverlay";
import { Skeleton } from "@/components/shared/Skeleton";
import { Spinner } from "@/components/shared/Spinner";
import { Button } from "@/components/ui/button";
import { EFError } from "@/lib/api/_invoke";
import {
  apiAnswerBill,
  apiGetPayCode,
  apiPayAway,
  awayCountdown,
  billCanCancel,
  billEnded,
  billIsLive,
  type BillTyping,
  clockSkew,
  type GuestBill,
  type PayCode,
  ticketClock,
  ticketEndedSentence,
  quietLine,
  TICKET_MINUTES,
} from "@/lib/api/pay-bill";
import { apiListVisits } from "@/lib/api/tab";
import { money, WALLET_CACHE_KEY } from "@/lib/api/wallet";
import { href } from "@/lib/routes/href";
import { navigateTo } from "@/lib/navigate";
import { fetchCached, invalidateCached } from "@/lib/screen-cache";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { useLocale, useT } from "@/i18n/useT";
import { useLiveBill } from "@/lib/realtime/use-live-bill";
import { useWakeLock } from "@/lib/use-wake-lock";
import { cn } from "@/lib/utils";
import { useBillOffer } from "./BillOfferBox";
import { dropOwned, openPrepays, readOwned, writeOwned } from "@/lib/bill-offer";
import { useServerProfile } from "@/lib/identity-context";
import { PaySection, StepBody, StepStrip, TicketHeader, WAIT } from "./pay-flow";
import { type CreditPlace, networkFailure, PlacePhoto, QUIET_BUTTON_CLASS, useCreditPlaces } from "./pay-common";
import { STATUS_BOX_CLASS, STATUS_TONE_CLASS, type StatusTone } from "@/lib/ticket-status";

// THE WAITER LEADS (Pato, 2026-11-24, MESITA-4823): /pay/code. The guest's one
// general Mesita QR, never a place's; the waiter scans it and sends the bill;
// this same screen becomes the bill:
//
// The steps read QR · Bill · Payment · Receipt (MESITA-4889, MESITA-4928).
// FOUR VIEWS (MESITA-4883, Pato: "1. QR 2. Write Bill (observe in real time)
// 3. Pay Bill 4. Receipt"; three under MESITA-4878):
//   1 QR          "Show this to your waiter"; opened from a place, the guest's
//                 credits there and nothing more (MESITA-4881, Pato: "don't
//                 overexplain here"; no cashback since MESITA-5145)
//   2 Bill      the bill and the tip as the waiter types them (no waiter
//                 code since MESITA-5464), heard live on the bill's topic;
//                 shown, never paid
//   3 Payment     what it comes to and the handshake: the guest's Pay and the
//                 waiter's Receive, in any order, then the receipt by itself;
//                 before Pay, the optional Prepay box (BillOfferBox, MESITA-5145)
//   4 Receipt   /pay/bill/<id>
//   over       cancelled or expired: the red screen, "Checkout ended" and why
//              in the guest's words, then Back to Pay (MESITA-5780)
//
// TEN MINUTES (MESITA-5236): every ticket step (open, sent, declined,
// accepted) shows one small line, "9:41 left", from the server's deadline_at
// and its clock (server_time), never the device's alone; the header ✕ ends
// the ticket for both sides after a confirm. Confirming has no ✕ and no clock.
// Back and the tab bar only navigate: the ticket stays live.
//
// `from`, the place the guest picked, goes with the QR (MESITA-4904). Credits are used to the maximum
// and never pay the tip; the server works every number out, and Pay names
// the version on screen.

// THE SCREEN LISTENS (MESITA-5780): when the read answers the bill's Realtime
// `topic` (MESITA-5740, flag bill_realtime) and the channel is joined, every
// { version } on it re-reads and the waiter's digits arrive as a preview.
// NO FAST LOOP (MESITA-5824): with a live bill, the only timed read is
// LISTEN_MS, joined or not: the safety net for a blocked WebSocket and the
// guest's heartbeat (it stamps guest_seen_at). Before a bill there is no topic
// yet, so the QR is read every LIVE_MS until the waiter scans it; an ended
// ticket has no topic either and reads every ENDED_MS for the waiter's next.
//
// OFF THE TOPIC (MESITA-5939): the waiter's digits travel only on the topic,
// so a guest whose join failed sees the QR and "waiting for your waiter"
// while the waiter types, then the bill at the next read once it is sent.

/** The QR waits for the scan: no bill, so no topic to hear it on. */
const LIVE_MS = 1000;
/** The QR untouched for two minutes. */
const SLOW_MS = 5000;
/** With a bill, joined to its topic or not: one read every 5 s, whatever the
 *  step. Under the grace floor (config-section-money.test.ts pins it). */
const LISTEN_MS = 5000;
/** An ended ticket: still followed (the server shows an ended bill only to a
 *  read that names it), read as often as the phone's QR (MESITA-5939). */
const ENDED_MS = 3000;
/** A new QR this long before the old one ends. */
const RENEW_MS = 60_000;
/** A bill that just changed can't be accepted by a tap already on its way. */
const REARM_MS = 1000;
const CODE_KEY = "mesita.pay.code";
/** The ✕'s answer, or the screen gives the ✕ back (D-A4). */
const CANCEL_WAIT_MS = 5000;
// The lines below are the catalog's (pay.code.*, MESITA-5821): the screen's
// explanations read in the guest's language; buttons, titles and statuses
// stay English.
const CANCEL_FAILED = "pay.code.cancelFailed";
const CONFIRMING_LINE = "pay.code.confirming";
/** A payment stuck past the review cap (MESITA-5274): never a spinner forever. */
const CHECKING_LINE = "pay.code.checking";

/** One side of the handshake: a word and an icon, never colour alone. */
function HandshakeSide({ who, ready }: { who: string; ready: boolean }) {
  const t = useT();
  return (
    <span className="flex w-20 flex-col items-center gap-1 text-center" data-handshake-side={who} data-ready={ready}>
      <span className={cn("flex h-11 w-11 items-center justify-center rounded-full border-2 transition-all duration-300", ready ? "border-[#00D66F] bg-[#00D66F] text-neutral-950" : "border-border text-muted-foreground border-dashed")} aria-hidden>
        {ready ? <Check className="h-6 w-6" strokeWidth={3} /> : <Loader2 className="h-5 w-5 animate-spin motion-reduce:animate-none" />}
      </span>
      <span className="text-sm font-semibold">{who}</span>
      <span className={cn("text-xs", ready ? "font-semibold text-green-700" : "text-muted-foreground")}>{ready ? t("pay.code.ready") : t("pay.code.waiting")}</span>
    </span>
  );
}

/** An amount that moves as it is typed (MESITA-4886, Pato: "add an animation
 *  that is live"): a character that changed rises into place. */
function LiveAmount({ text, className }: { text: string; className?: string }) {
  return (
    <span className={cn("inline-flex tabular-nums", className)}>
      <span className="sr-only">{text}</span>
      {[...text].map((ch, i) => (
        <span key={`${i}:${ch}`} className="animate-in fade-in slide-in-from-bottom-2 zoom-in-75 duration-200 motion-reduce:animate-none" aria-hidden>
          {ch}
        </span>
      ))}
    </span>
  );
}

/** Three dots that breathe while the waiter types. */
function LiveDots() {
  return (
    <span className="ml-1 inline-flex items-end gap-1" aria-hidden>
      {["", "[animation-delay:150ms]", "[animation-delay:300ms]"].map((d) => (
        <span key={d} className={cn("bg-muted-foreground h-1.5 w-1.5 animate-bounce rounded-full motion-reduce:animate-none", d)} />
      ))}
    </span>
  );
}

/** The QR kept for no signal, the signed-in guest's only (MESITA-6057:
 *  the tab's next guest was shown the last one's QR). */
function keptCode(owner: string | null): PayCode | null {
  const c = readOwned<PayCode>(CODE_KEY, owner);
  return c && typeof c.expires_at === "string" && Date.parse(c.expires_at) > Date.now() ? c : null;
}

export function PayCodeScreen({ from }: { from: string | null }) {
  const router = useRouter();
  const tr = useT();
  const locale = useLocale();
  const getSupabase = useLazyBrowserSupabase();
  const places = useCreditPlaces();
  const here = from ? (places?.find((p) => p.place_id === from) ?? null) : null;
  // Whose QR and Prepay lock this tab keeps (MESITA-6057). The lock's owner
  // is set during this render, before useBillOffer below reads it.
  const owner = useServerProfile()?.id ?? null;
  openPrepays.owner(owner);

  const [code, setCode] = useState<PayCode | null>(null);
  const [codeFailed, setCodeFailed] = useState(false);
  const [bill, setBill] = useState<GuestBill | null>(null);
  const [misses, setMisses] = useState(0);
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  // The waiter lost the bill's page: the QR again, for the accepted bill (MESITA-4831).
  const [showAgain, setShowAgain] = useState(false);
  const [typing, setTyping] = useState<BillTyping | null>(null);
  // MESITA-5762: the waiter's scan was refused for the hourly checkout limit.
  const [limited, setLimited] = useState(false);
  // The guest wants the QR back while the waiter types: kept for the change
  // on screen when it was asked, so the next change brings the bill back.
  const [qrAt, setQrAt] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // When the last read landed: the server's away countdown counts from it.
  const [readAt, setReadAt] = useState(() => Date.now());
  const [armedAt, setArmedAt] = useState(0);
  // The itemized bill stays behind Why until the guest asks (MESITA-4955).
  const [whyOpen, setWhyOpen] = useState(false);
  // The server's clock minus this device's, from the last read; null until
  // the first one, and no timer is drawn before it (D-A8).
  const [skew, setSkew] = useState<number | null>(null);
  const [cancelling, setCancelling] = useState(false);
  // "New ticket from your waiter", once, on the bill that replaced an ended one (D-A10).
  const [newTicket, setNewTicket] = useState<string | null>(null);
  const cancelSeq = useRef(0);
  // Bills seen accepted here: ending one released held credits (D-A3).
  const [held, setHeld] = useState<readonly string[]>([]);
  const lastEnded = useRef<string | null>(null);
  const endedHeading = useRef<HTMLHeadingElement>(null);
  const following = useRef<string | null>(null);
  // The followed bill still runs: an ended one is read at ENDED_MS.
  const followingLive = useRef(false);
  const seen = useRef("");
  const changedAt = useRef(0);
  const alive = useRef(true);
  const reads = useRef(0);
  // The receipt is opened once: a second replace starts it over (MESITA-4891).
  const opened = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const take = useCallback(
    (b: GuestBill | null, t: BillTyping | null, serverTime?: string, readAt = Date.now()) => {
      const k = clockSkew(serverTime, readAt);
      if (k !== null) setSkew(k);
      setMisses(0);
      setTyping(t);
      setNow(Date.now());
      setReadAt(Date.now());
      const shown = b;
      // A live ticket is followed, so when it ends it stays on screen.
      if (billIsLive(shown)) following.current = shown.id;
      followingLive.current = billIsLive(shown);
      if (shown && (shown.state === "accepted" || shown.state === "confirming")) setHeld((h) => (h.includes(shown.id) ? h : [...h, shown.id]));
      if (billIsLive(shown) && lastEnded.current && lastEnded.current !== shown.id) {
        lastEnded.current = null;
        setNewTicket(shown.id);
      }
      if (billEnded(shown)) lastEnded.current = shown.id;
      const key = `${shown ? `${shown.id}:${shown.state}:${shown.version}:${shown.waiter_ready === true}` : ""}:${t ? `${t.step}:${t.bill_cents}:${t.tip_cents}` : ""}`;
      if (key !== seen.current) {
        seen.current = key;
        changedAt.current = Date.now();
        setArmedAt(Date.now() + REARM_MS);
        if (billEnded(shown)) setError(null);
      }
      if (shown?.state === "paid" && shown.attempt_id) {
        if (!opened.current) {
          opened.current = true;
          // Tickets and Me read these: this visit and its credits are new.
          invalidateCached(WALLET_CACHE_KEY);
          invalidateCached("activity-visits");
          void fetchCached("activity-visits", () => apiListVisits(getSupabase())).catch(() => {});
          navigateTo(router, href("payBill", { billId: shown.attempt_id }), { replace: true });
        }
      }
      setBill(shown);
    },
    [router, getSupabase],
  );

  const refresh = useCallback(async () => {
    const n = ++reads.current;
    try {
      const sent = Date.now();
      const r = await apiGetPayCode(getSupabase(), following.current ? { bill_id: following.current } : {});
      if (alive.current && n === reads.current) {
        setLimited(r.checkout_limit === true);
        take(r.bill, r.typing ?? null, r.server_time, Math.round((sent + Date.now()) / 2));
      }
    } catch {
      if (alive.current) setMisses((x) => x + 1);
    }
  }, [getSupabase, take]);

  // PREPAY INSIDE PAY BILL (MESITA-5145): the one optional box before Pay.
  const offerBox = useBillOffer(bill, refresh);

  // THE BILL'S TOPIC (MESITA-5780): a { version } or a rejoin re-reads; the
  // waiter's digits arrive as a preview; the waiter gone from the topic is
  // the amber "Reconnecting…". Null topic: nothing opens, the loop polls.
  const liveBill = useLiveBill(billIsLive(bill) ? bill.topic : null, () => void refresh());

  const mint = useCallback(async () => {
    try {
      const sent = Date.now();
      const r = await apiGetPayCode(getSupabase(), { mint: true, ...(from ? { place_id: from } : {}), ...(following.current ? { bill_id: following.current } : {}) });
      if (!alive.current) return;
      setCodeFailed(false);
      if (r.code) {
        setCode(r.code);
        // Private mode or no known guest: a reload mints another.
        writeOwned(CODE_KEY, owner, r.code);
      }
      reads.current++;
      setLimited(r.checkout_limit === true);
      take(r.bill, r.typing ?? null, r.server_time, Math.round((sent + Date.now()) / 2));
    } catch {
      if (!alive.current) return;
      // No signal: the last QR still works until it ends.
      const kept = keptCode(owner);
      if (kept) setCode(kept);
      else setCodeFailed(true);
    }
  }, [getSupabase, take, from, owner]);

  const live = billIsLive(bill);
  // THE CLOCK STARTS AT THE SCAN (Pato, MESITA-5290: "it's a counter, it must
  // not be frozen"): while a waiter is typing before the bill opens, the scan's clock.
  const scanDeadline = !bill && typing?.deadline_at ? typing.deadline_at : null;
  const canCancel = billCanCancel(bill);
  const clock = canCancel && skew !== null ? ticketClock(bill.deadline_at ?? bill.expires_at, skew, now, bill.state, locale) : null;
  const ending = clock?.ending === true;
  const endedId = billEnded(bill) ? bill.id : null;
  const rescan = showAgain && bill?.state === "accepted";
  const showing = !bill || bill.state === "open" || rescan;

  useEffect(() => {
    const id = setTimeout(() => void mint(), 0);
    return () => clearTimeout(id);
  }, [mint]);

  // A new QR before this one ends, while it is the one on screen.
  useEffect(() => {
    if (!code || !showing) return;
    const wait = Math.max(Date.parse(code.expires_at) - Date.now() - RENEW_MS, 1000);
    const id = setTimeout(() => void mint(), wait);
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.parse(code.expires_at) - Date.now() < RENEW_MS) void mint();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [code, showing, mint]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      if (opened.current) return;
      if (document.visibilityState === "visible") await refresh();
      const idle = Date.now() - changedAt.current;
      if (alive.current && !opened.current) timer = setTimeout(() => void loop(), following.current ? (followingLive.current ? LISTEN_MS : ENDED_MS) : idle > 120_000 ? SLOW_MS : LIVE_MS);
    };
    timer = setTimeout(() => void loop(), LIVE_MS);
    // A LOCKED PHONE DOES NOT END A CHECKOUT (MESITA-5940): the loop reads
    // only on screen, so leaving it with a live bill sends one away read and
    // the server excuses the guest for its lock allowance before the grace.
    const onVisible = () => {
      if (document.visibilityState === "hidden") {
        if (followingLive.current && following.current && !opened.current) void apiPayAway(getSupabase(), following.current).catch(() => {});
        return;
      }
      if (!opened.current) void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh, getSupabase]);

  // The countdown, and Accept's one-second re-arm.
  useEffect(() => {
    if (!live && !scanDeadline) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [live, scanDeadline]);
  // At 0 the server decides: read every second until it answers (D-A4).
  useEffect(() => {
    if (!ending) return;
    const id = setInterval(() => void refresh(), 1000);
    return () => clearInterval(id);
  }, [ending, refresh]);
  // An ended ticket takes the focus to what ended it (D-A12).
  useEffect(() => {
    if (endedId) endedHeading.current?.focus();
  }, [endedId]);
  useWakeLock(showing || live);

  // The guest's ✕ is cancelTicket's, never an answer.
  async function answer(action: "accept" | "decline" | "not_mine") {
    if (!bill || busy) return;
    setBusy(action === "not_mine" ? "decline" : action);
    setShowAgain(false);
    setError(null);
    try {
      await apiAnswerBill(getSupabase(), {
        bill_id: bill.id,
        action,
        ...(action === "accept" || action === "decline" ? { version: bill.version } : {}),
      });
      if (action === "not_mine") {
        reads.current++;
        following.current = null;
        setBill(null);
        setCode(null);
        dropOwned(CODE_KEY);
        await mint();
      } else await refresh();
    } catch (e) {
      // A lost answer is safe to tap again: the bill is accepted once.
      setError(e instanceof EFError && e.status !== null && e.status < 500 ? e.message : networkFailure());
      await refresh();
    } finally {
      if (alive.current) {
        setBusy(null);
        setConfirmCancel(false);
      }
    }
  }

  // THE GUEST'S ✕ (MESITA-5236): ends the ticket for both sides, in any live
  // state. "Cancelling…" until the server answers; nothing in 5 s gives the ✕
  // back with one line (D-A4). A late yes still ends it on the next read.
  async function cancelTicket() {
    if (!bill || cancelling) return;
    const n = ++cancelSeq.current;
    following.current = bill.id;
    setConfirmCancel(false);
    setShowAgain(false);
    setCancelling(true);
    setError(null);
    const late = setTimeout(() => {
      if (!alive.current || cancelSeq.current !== n) return;
      cancelSeq.current++;
      setCancelling(false);
      setError(tr(CANCEL_FAILED));
    }, CANCEL_WAIT_MS);
    try {
      await apiAnswerBill(getSupabase(), { bill_id: bill.id, action: "cancel" });
    } catch (e) {
      if (alive.current && cancelSeq.current === n) {
        const code = e instanceof EFError ? e.code : null;
        // Paid opens the receipt and ended shows who ended it, on the read below.
        if (code === "confirming") setError(tr(CONFIRMING_LINE));
        else if (code !== "paid" && code !== "ended") setError(e instanceof EFError && e.status !== null && e.status < 500 && e.code !== "try_again" ? e.message : tr(CANCEL_FAILED));
      }
    } finally {
      clearTimeout(late);
    }
    await refresh();
    if (alive.current && cancelSeq.current === n) setCancelling(false);
  }

  // CLOSE LANDS ON PAY (Pato, 2026-11-26, MESITA-5033). Picking a place
  // replaces the consumer page under this screen, so Back can miss it.
  const leave = () => navigateTo(router, href("pay"), { replace: true, motion: "pop" });
  // THE COUNTER, ON TOP OF THE STEP BAR (Pato, MESITA-5290). Before a scan a
  // grey label; from the scan the live count (black, amber in its last
  // minute); once the clock no longer matters, the outcome in its box.
  const scanClock = scanDeadline && skew !== null ? ticketClock(scanDeadline, skew, now, "open", locale) : null;
  const shownClock = clock ?? scanClock;
  const outcome: { label: string; tone: StatusTone } | null =
    bill?.state === "confirming" ? { label: "Confirming…", tone: "amber" }
      : bill?.state === "paid" ? { label: "Paid", tone: "green" }
      : bill && billEnded(bill) ? { label: "Not paid", tone: "grey" }
      : null;
  const clockLine = outcome ? (
    <span className={cn(STATUS_BOX_CLASS, STATUS_TONE_CLASS[outcome.tone])} data-ticket-clock="outcome">
      {outcome.label}
    </span>
  ) : cancelling ? (
    <p className="text-muted-foreground text-sm" role="status" data-ticket-clock="cancelling">
      {tr("pay.code.cancelling")}
    </p>
  ) : shownClock ? (
    <p role="timer" aria-live="off" className={cn("text-base font-semibold tabular-nums", shownClock.warn ? WAIT : "text-foreground")} data-ticket-clock={shownClock.ending ? "ending" : shownClock.warn ? "warn" : "on"}>
      {shownClock.text}
    </p>
  ) : !bill ? (
    <p className="text-muted-foreground text-sm tabular-nums" data-ticket-clock="ready">
      {tr("pay.code.minutesToCheckOut", { minutes: TICKET_MINUTES })}
    </p>
  ) : null;
  // RECONNECTING (MESITA-5780): on a bill with a topic, the waiter gone from
  // it, the server saying the waiter's phone is quiet, or this phone's own
  // reads failing: amber, with the server's countdown when it gives one.
  // It never ends anything: only the server's read does.
  const away = live && !!bill?.topic && (liveBill.waiterAway || !!bill.other_quiet || misses >= 1);
  const awayLeft = away ? awayCountdown(bill?.other_quiet, readAt, now) : null;
  const awayLine = away ? (
    <p className={cn("flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-center text-sm font-semibold", STATUS_TONE_CLASS.amber)} role="status" data-reconnecting>
      <Loader2 className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden />
      <span>
        {tr("pay.reconnecting")}
        {awayLeft ? ` · ${tr("pay.closesIn", { time: awayLeft })}` : ""}
      </span>
    </p>
  ) : null;
  const accepted = bill?.state === "accepted";
  const frame = (title: string, body: React.ReactNode, footer: React.ReactNode, step: number | "done", ticket = true) => (
    <div className="bg-card flex h-full min-h-0 flex-1 flex-col" data-pay-code={bill?.state ?? "qr"}>
      {/* ✕ on a live ticket ends it after a confirm; confirming has none (D-A5). */}
      <TicketHeader
        title={title}
        onClose={ticket && canCancel ? () => setConfirmCancel(true) : ticket && bill?.state === "confirming" ? undefined : leave}
        closeLabel={ticket && canCancel ? "Cancel ticket" : "Close"}
        closeDisabled={ticket && canCancel && cancelling}
      />
      {/* ONE STRIP AT THE TOP (MESITA-5290): the counter, then the step bar. */}
      <div className="border-border flex shrink-0 flex-col items-center gap-2 border-b px-4 py-3" data-pay-top>
        {ticket ? clockLine : null}
        {ticket ? awayLine : null}
        <StepStrip at={step} className="w-full" />
      </div>
      <div className="flex min-h-0 flex-1 flex-col px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <StepBody className="min-h-0 flex-1">
          {misses >= 2 ? (
            <p className="text-muted-foreground text-sm" role="status">
              {bill?.state === "accepted" || bill?.state === "confirming" || bill?.waiter_ready ? tr("pay.code.offlineHeld") : tr("pay.code.offline")}
            </p>
          ) : null}
          {body}
          {error ? (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          ) : null}
        </StepBody>
        <div className="border-border -mx-4 mt-3 flex shrink-0 flex-col gap-3 border-t px-4 pt-3">
          {footer}
          {ticket && !bill?.topic && quietLine(bill?.other_quiet, locale) ? (
            <p className={cn("text-center text-sm font-semibold", WAIT)} role="status" data-other-quiet>
              {quietLine(bill?.other_quiet, locale)}
            </p>
          ) : null}
        </div>
      </div>
      {ticket && canCancel ? (
        <LocalDialog open={confirmCancel} onClose={() => setConfirmCancel(false)} ariaLabel={tr("pay.code.cancelTitle")}>
          <div className="p-5">
            <p className="text-base font-semibold">{tr("pay.code.cancelTitle")}</p>
            <p className="text-muted-foreground mt-2 text-sm">
              {accepted ? tr("pay.code.cancelBodyHeld") : tr("pay.code.cancelBody")}
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                className="border-border bg-card hover:bg-muted inline-flex h-11 flex-1 items-center justify-center rounded-full border px-4 text-sm font-semibold transition"
                onClick={() => setConfirmCancel(false)}
              >
                Keep ticket
              </button>
              <Button variant="danger" className="flex-1 px-4 text-sm font-semibold" disabled={cancelling} onClick={() => void cancelTicket()} data-ticket-cancel>
                Cancel ticket
              </Button>
            </div>
          </div>
        </LocalDialog>
      ) : null}
    </div>
  );

  // WRITE BILL: the waiter scanned and is typing. An open bill nobody types on
  // was left: the QR again, never $0.00.
  // The waiter's broadcast digits first (MESITA-5780), else the read's draft.
  // A preview only: the bill is what the read answers once it is sent.
  const preview: BillTyping | null = bill?.state === "open" && liveBill.typing ? { ...liveBill.typing, deadline_at: typing?.deadline_at ?? null } : typing;
  // "Show my QR" lasts until the next change: new digits or a new version.
  const changeKey = `${bill ? `${bill.id}:${bill.version}` : ""}:${preview ? `${preview.step}:${preview.bill_cents}:${preview.tip_cents}` : ""}`;
  const writing = !rescan && (!bill || bill.state === "open") && qrAt !== changeKey && preview !== null;
  if (writing) {
    const shown = (c: number) => money(c, here?.currency ?? "mxn");
    const t = preview;
    const row = (label: string, cents: number, on: boolean, empty: string) => (
      <div className={cn("flex items-center justify-between gap-3 rounded-2xl border-2 px-4 py-4 transition-all duration-300", on ? "border-[#00D66F] bg-[#00D66F]/10" : "border-border")} data-write-bill-row={label}>
        <dt className={cn("text-base font-semibold", !on && "text-muted-foreground")}>{tr(label === "Bill" ? "pay.code.rowBill" : "pay.code.rowTip")}</dt>
        <dd className={cn("flex items-center gap-1 text-2xl font-bold tabular-nums", cents === 0 && "text-muted-foreground")}>
          <LiveAmount text={cents > 0 ? shown(cents) : empty} />
          {on ? <span className="h-7 w-0.5 animate-pulse rounded-full bg-[#00A85A] motion-reduce:animate-none" aria-hidden /> : null}
        </dd>
      </div>
    );
    return frame(
      "Bill",
      <section className="flex min-h-fit flex-1 flex-col justify-center gap-4 py-4" data-write-bill={t.step}>
        <div className="flex flex-col items-center gap-1 text-center">
          <p className="mb-2 flex items-center gap-2 rounded-full bg-[#00D66F]/15 px-3 py-1 text-sm font-semibold">
            <span className="relative flex h-2.5 w-2.5" aria-hidden>
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#00D66F] opacity-75 motion-reduce:animate-none" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#00A85A]" />
            </span>
            Live
          </p>
          <p className="text-muted-foreground text-base" role="status">
            {t.step === "bill" ? tr("pay.code.writingBill") : tr("pay.code.writingTip")}
            <LiveDots />
          </p>
          <p className={cn("leading-tight font-bold tracking-tight tabular-nums", shown(t.bill_cents + t.tip_cents).length > 10 ? "text-4xl" : "text-5xl")}>
            <LiveAmount text={shown(t.bill_cents + t.tip_cents)} />
          </p>
        </div>
        <dl className="flex flex-col gap-2">
          {row("Bill", t.bill_cents, t.step === "bill", shown(0))}
          {row("Tip", t.tip_cents, t.step === "tip", shown(0))}
        </dl>
        <p className="text-muted-foreground text-center text-sm">{tr("pay.code.checkNext")}</p>
      </section>,
      <button type="button" className={QUIET_BUTTON_CLASS} onClick={() => setQrAt(changeKey)}>
        Show my QR
      </button>,
      2,
    );
  }

  // THE QR.
  if (!bill || bill.state === "open" || rescan) {
    // No cashback in the MVP (MESITA-5145): the credits here, nothing more.
    const credits = here ? here.available_cents : 0;
    return frame(
      "Your QR",
      <>
        {here && credits > 0 ? (
          <PaySection className="flex items-center gap-3 px-4 py-3" data-pay-code-from>
            <PlacePhoto place={here} className="h-10 w-10" />
            <span className="min-w-0 flex-1 text-left">
              <span className="block truncate text-base font-semibold">{here.name}</span>
              <span className="text-muted-foreground block truncate text-sm">{tr("pay.code.inCredits", { amount: money(credits, here.currency) })}</span>
            </span>
          </PaySection>
        ) : null}
        <PaySection className="flex min-h-0 flex-1 flex-col items-center gap-3 p-4 text-center">
          {/* A HEADING STAYS A HEADING (MESITA-6053): the live region is the
              wrapper, so the outline keeps the step's h2. */}
          <div role="status">
            <h2 className="text-base font-semibold">{tr("pay.code.showWaiter")}</h2>
          </div>
          {bill?.state === "open" ? <p className="text-muted-foreground text-sm">{tr("pay.code.waitingWaiter")}</p> : null}
          {limited && bill?.state !== "open" ? (
            <p className="text-destructive text-sm" role="alert" data-pay-checkout-limit>
              {tr("pay.checkoutLimit")}
            </p>
          ) : null}
          <div className="flex min-h-[80px] w-full flex-1 items-center justify-center">
            <div className="flex aspect-square h-full max-h-[340px] max-w-full items-center justify-center rounded-2xl bg-white">
              {code ? (
                <QRCodeSVG value={code.url} size={340} marginSize={0} style={{ width: "100%", height: "100%" }} title="Your Mesita QR" />
              ) : codeFailed ? (
                <div className="flex flex-col items-center gap-3">
                  <p className="text-muted-foreground text-sm" role="alert">
                    {tr("pay.code.qrFailed")}
                  </p>
                  <button
                    type="button"
                    className={cn(QUIET_BUTTON_CLASS, "w-auto")}
                    onClick={() => {
                      setCodeFailed(false);
                      void mint();
                    }}
                  >
                    Try again
                  </button>
                </div>
              ) : (
                <Skeleton className="h-full min-h-[200px] w-full min-w-[200px] rounded-xl" />
              )}
            </div>
          </div>
        </PaySection>
        {here ? null : <YourCredits places={places} />}
      </>,
      rescan ? (
        <button type="button" className={QUIET_BUTTON_CLASS} onClick={() => setShowAgain(false)}>
          Back to the bill
        </button>
      ) : null,
      rescan ? 3 : 1,
    );
  }

  const m = (c: number) => money(c, bill.currency);
  const q = bill.quote;
  const placeName = bill.place.name ?? tr("pay.code.aPlace");
  const took = bill.took_cents ?? null;
  // DECLINED IS LIVE (MESITA-5236): the waiter fixes it and sends it again;
  // the guest waits on the Bill step, ✕ and clock as any ticket.
  if (bill.state === "declined") {
    return frame(
      "Bill",
      <PaySection className="flex flex-col items-center p-4 text-center" data-pay-declined>
        <Loader2 className="text-muted-foreground h-8 w-8 animate-spin motion-reduce:animate-none" aria-hidden />
        <div role="status" className="mt-2">
          <h2 className="text-base font-semibold">{tr("pay.code.declined")}</h2>
        </div>
        <p className="text-muted-foreground mt-1 max-w-xs text-sm">
          {took !== null && took > 0 ? tr("pay.code.declinedTook", { amount: m(took) }) : tr("pay.code.declinedBody")}
        </p>
      </PaySection>,
      null,
      2,
    );
  }
  // CHECKOUT ENDED (MESITA-5780; D-A3): the whole screen in the catalog's red,
  // "Checkout ended" and the stored reason in the guest's words (every one
  // says nothing was paid), the credits a hold gave back, the cash or card
  // the waiter recorded, then one way out: Back to Pay.
  if (bill.state === "cancelled" || bill.state === "expired") {
    const back = held.includes(bill.id);
    return (
      <div className={cn("flex h-full min-h-0 flex-1 flex-col", STATUS_TONE_CLASS.red)} data-pay-code={bill.state} data-pay-ended={bill.cancel_reason ?? bill.ended_by ?? bill.left_by ?? bill.state}>
        <TicketHeader title={tr("pay.checkoutEnded")} onClose={leave} closeLabel="Close" />
        <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-5 py-6 text-center">
          <XCircle className="h-14 w-14 shrink-0" strokeWidth={1.75} aria-hidden />
          <div role="status" className="mt-3">
            <h2 ref={endedHeading} tabIndex={-1} className="text-2xl font-bold tracking-tight outline-none">
              {tr("pay.checkoutEnded")}
            </h2>
          </div>
          <p className="mt-2 max-w-xs text-base" data-pay-ended-why>
            {ticketEndedSentence(bill, locale)}
          </p>
          {/* A FAILED CHECKOUT, IN FULL (Pato, MESITA-5271): what the bill was,
              where the credits are, the cash or card already handed over. */}
          <dl className="mt-5 w-full max-w-sm divide-y divide-current/15 border-t border-current/15 text-left text-sm" data-pay-ended-facts>
            {bill.bill_cents ? (
              <div className="flex min-h-11 items-center justify-between gap-3">
                <dt>{tr("pay.code.rowBill")}</dt>
                <dd className="font-semibold tabular-nums">{money(bill.bill_cents + bill.tip_cents, bill.currency)}</dd>
              </div>
            ) : null}
            <div className="flex min-h-11 items-center justify-between gap-3">
              <dt>{tr("pay.code.yourCredits")}</dt>
              <dd className="font-semibold">{back ? tr("pay.code.creditsBack") : tr("pay.code.creditsUnused")}</dd>
            </div>
            <div className="flex min-h-11 items-center justify-between gap-3">
              <dt>{tr("pay.code.cashOrCard")}</dt>
              <dd className="text-right font-semibold">{bill.took_cents ? tr("pay.code.waiterTook", { amount: money(bill.took_cents, bill.currency) }) : tr("pay.code.nothingRecorded")}</dd>
            </div>
          </dl>
          {bill.took_cents ? <p className="mt-3 max-w-xs text-sm">{tr("pay.code.askBack")}</p> : null}
        </div>
        <div className="flex shrink-0 flex-col gap-3 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {/* A Prepay still running when the bill window ended: it stays safe. */}
          {offerBox.locked ? offerBox.box : null}
          <Button size="lg" className="min-h-12 w-full text-base font-semibold" onClick={leave} data-pay-ended-back>
            {tr("pay.backToPay")}
          </Button>
        </div>
      </div>
    );
  }

  // A live bill read without its quote: wait for the next read.
  if (!q) {
    return frame(
      "Payment",
      <PaySection className="flex flex-col items-center p-4 text-center">
        <Loader2 className="text-muted-foreground h-8 w-8 animate-spin motion-reduce:animate-none" aria-hidden />
      </PaySection>,
      null,
      3,
    );
  }

  // THE AMOUNT (Pato, 2026-11-25, MESITA-4955): one instruction and the cash
  // or card still owed, including $0.00. Why opens that bill in a modal
  // (MESITA-4962). Every number is the server's.
  const nothingOwed = q.outside_cents === 0;
  const big = m(q.outside_cents);
  const say = tr("pay.code.payWaiter");
  const line = (label: string, value: string, good = false) => (
    <div className={cn("flex min-h-11 items-center justify-between gap-3", good && "font-semibold text-green-700")}>
      <dt className={cn("truncate", !good && "text-muted-foreground")}>{label}</dt>
      <dd className={cn("shrink-0", !good && "font-semibold")}>{value}</dd>
    </div>
  );
  const ticket = (
    <section className="flex w-full shrink-0 flex-col text-left" aria-label={`${say} ${big}`} data-pay-bill-ticket>
      <div className="flex items-center gap-3">
        <PlacePhoto place={{ photo: bill.place.photo_url, name: placeName }} className="h-11 w-11" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-semibold">{placeName}</span>
          {from && from !== bill.place.id ? <span className="block truncate text-sm text-muted-foreground">{tr("pay.code.otherPlace")}</span> : null}
        </span>
      </div>
      <p className="mt-4 text-2xl font-semibold leading-tight">{say}</p>
      <p className={cn("mt-3 rounded-3xl bg-[#00D66F] px-5 py-6 text-center leading-tight font-bold tracking-tight text-neutral-950 tabular-nums", big.length > 10 ? "text-4xl" : "text-5xl")}>{big}</p>
      <button
        type="button"
        className="bg-foreground text-background mt-3 flex min-h-12 w-full items-center justify-center rounded-2xl text-base font-semibold"
        aria-haspopup="dialog"
        onClick={() => setWhyOpen(true)}
      >
        Why?
      </button>
      <LocalDialog open={whyOpen} onClose={() => setWhyOpen(false)} ariaLabel="Why?" fit>
        <div className="flex items-center justify-between gap-3 px-5 pt-5">
          <h2 className="text-xl font-semibold">Why?</h2>
          <button
            type="button"
            onClick={() => setWhyOpen(false)}
            aria-label="Close"
            className="border-border hover:bg-muted flex h-11 w-11 items-center justify-center rounded-full border"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <dl className="divide-border divide-y px-5 pt-2 pb-5 text-base tabular-nums" data-pay-bill-rows>
          {line(tr("pay.code.rowBill"), m(bill.bill_cents ?? 0))}
          {q.credit_cents > 0 ? line(tr("pay.code.yourCredits"), `−${m(q.credit_cents)}`, true) : null}
          {bill.tip_cents > 0
            ? line(bill.bill_cents ? tr("pay.code.tipPercent", { percent: Math.round((bill.tip_cents * 100) / bill.bill_cents) }) : tr("pay.code.rowTip"), m(bill.tip_cents))
            : null}
          {/* No cashback row: cashback is off in the MVP (MESITA-5145). */}
        </dl>
      </LocalDialog>
    </section>
  );

  // THE HANDSHAKE (Pato, 2026-11-24, MESITA-4889: "a screen that waits for both
  // sides to confirm, not sequential order, but just both sides to coincide").
  const changed = took !== null && !bill.waiter_ready && took !== q.outside_cents;
  const changedLine = changed ? (
    <p className={cn("shrink-0 text-center text-sm font-semibold", WAIT)} role="status">
      {tr("pay.code.changed", { took: m(took), now: m(q.outside_cents) })}
    </p>
  ) : null;
  const handshake = (
    <div className="border-border flex shrink-0 items-center rounded-2xl border px-4 py-3" role="status" data-handshake>
      <HandshakeSide who={tr("pay.code.you")} ready={bill.state === "accepted"} />
      <span className={cn("h-0.5 flex-1 rounded-full", bill.state === "accepted" || bill.waiter_ready ? "bg-[#00D66F]" : "bg-border")} aria-hidden />
      <HandshakeSide who={tr("pay.code.waiter")} ready={bill.waiter_ready === true} />
    </div>
  );

  // CONFIRMING, or paid and on its way to the receipt.
  if (bill.state === "confirming" || bill.state === "paid") {
    return frame(
      bill.state === "paid" ? "Paid" : "Confirming…",
      <PaySection className="flex flex-col items-center p-4 text-center">
        <Loader2 className="h-10 w-10 animate-spin motion-reduce:animate-none" aria-hidden />
        <div role="status" className="mt-2">
          <h2 className="text-xl font-semibold">{bill.state === "paid" ? tr("pay.code.paidOpening") : "Confirming…"}</h2>
        </div>
        {bill.state === "confirming" ? <p className="text-muted-foreground mt-1 text-sm">{tr(bill.checking ? CHECKING_LINE : CONFIRMING_LINE)}</p> : null}
      </PaySection>,
      bill.state === "paid" && bill.attempt_id ? (
        <button type="button" className={QUIET_BUTTON_CLASS} onClick={() => navigateTo(router, href("payBill", { billId: bill.attempt_id ?? "" }), { replace: true })}>
          See receipt
        </button>
      ) : null,
      3,
    );
  }

  // ACCEPTED: pay at the place; the waiter confirms.
  if (bill.state === "accepted") {
    return (
      <>
        {frame(
          "Payment",
          <>
            {ticket}
            {handshake}
            {changedLine}
            <p className="text-muted-foreground flex items-center justify-center gap-2 text-sm">
              <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />
              {tr("pay.code.waitingWaiter")}
            </p>
          </>,
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              className={cn(QUIET_BUTTON_CLASS, "h-11 w-auto px-5")}
              onClick={() => {
                setShowAgain(true);
                void mint();
              }}
            >
              Show my QR
            </button>
          </div>,
          3,
        )}
      </>
    );
  }

  // THE BILL: Pay or Decline. Their Pay closes it when the waiter is ready.
  return frame(
    "Payment",
    <>
      {ticket}
      {handshake}
      {changedLine}
      {newTicket === bill.id ? (
        <p className="shrink-0 text-center text-sm font-semibold" role="status" data-new-ticket>
          {tr("pay.code.newTicket")}
        </p>
      ) : null}
      <p className="text-muted-foreground flex shrink-0 items-center justify-center text-sm">
        <button type="button" className="min-h-11 font-semibold underline underline-offset-2" disabled={busy !== null} onClick={() => void answer("not_mine")}>
          Not my bill
        </button>
      </p>
      {offerBox.box}
    </>,
    // Decline a third, Pay two thirds: one clear next step.
    <div className="grid grid-cols-[1fr_2fr] gap-2">
      <button type="button" className={QUIET_BUTTON_CLASS} disabled={busy !== null} onClick={() => void answer("decline")} data-bill-decline>
        {busy === "decline" ? <Spinner size="sm" label="Declining" /> : "Decline"}
      </button>
      <Button
        size="lg"
        className="min-h-12 w-full rounded-2xl bg-[#00D66F] text-base font-semibold text-neutral-950 hover:bg-[#00c265]"
        disabled={busy !== null || now < armedAt || offerBox.locked}
        onClick={() => void answer("accept")}
        aria-label={offerBox.label ?? (nothingOwed ? `Use ${m(q.credit_cents)} of my credits` : `I paid ${m(q.outside_cents)} to my waiter`)}
        data-bill-accept
      >
        {busy === "accept" ? <Spinner size="sm" label="Confirming" /> : (offerBox.label ?? (nothingOwed ? "Use my credits" : `I paid ${big}`))}
      </Button>
    </div>,
    3,
  );
}

/** YOUR CREDITS UNDER THE QR (Pato, 2026-11-29, MESITA-5194: "B Pay"):
 *  Pay Bill opens this page with no place picked, so every place the guest
 *  holds credits at shows here, most first; the waiter's code names the
 *  place and its credits go first. Nothing while they load or with none. */
function YourCredits({ places }: { places: CreditPlace[] | null }) {
  const t = useT();
  const held = (places ?? []).filter((p) => p.available_cents > 0).sort((a, b) => b.available_cents - a.available_cents);
  if (held.length === 0) return null;
  return (
    <section className="bg-foreground mt-3 flex max-h-48 shrink-0 flex-col rounded-2xl px-1.5 pb-1.5" aria-labelledby="pay-code-credits" data-pay-code-credits>
      <h2 id="pay-code-credits" className="text-background flex h-11 shrink-0 items-center px-2.5 text-base font-semibold">
        {t("pay.code.yourCredits")}
      </h2>
      <div className="bg-card divide-border min-h-0 divide-y overflow-y-auto rounded-xl">
        {held.map((p) => (
          <div key={p.place_id} className="flex min-h-12 items-center gap-3 px-3 py-2">
            <PlacePhoto place={p} className="h-8 w-8" />
            <span className="min-w-0 flex-1 truncate text-base font-semibold">{p.name ?? t("pay.code.aPlace")}</span>
            <span className="shrink-0 text-base font-semibold tabular-nums">{money(p.available_cents, p.currency)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** The screen's shape while it loads. */
export function PayCodeLoading() {
  const router = useRouter();
  return (
    <div className="bg-card flex h-full min-h-0 flex-1 flex-col">
      <TicketHeader title="Your QR" onClose={() => navigateTo(router, href("pay"), { replace: true, motion: "pop" })} closeLabel="Close" />
      <div className="flex flex-1 flex-col px-4 py-4">
        <Skeleton className="min-h-0 w-full flex-1 rounded-2xl" aria-hidden />
      </div>
    </div>
  );
}
