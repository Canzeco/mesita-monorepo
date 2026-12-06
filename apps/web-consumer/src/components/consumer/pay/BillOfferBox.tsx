"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { usePlaceProfileLocale, usePlaceProfileT, type PlaceMoney, type VoucherKey } from "@mesita/place-profile";
import { limitReopenLine } from "@mesita/place-profile/lib/limit-reopen";
import { prepayOnSale } from "@mesita/place-profile/lib/offers";
import { moneyLabel } from "@mesita/place-profile/lib/money";
import { Skeleton } from "@/components/shared/Skeleton";
import { Spinner } from "@/components/shared/Spinner";
import { trackEvent } from "@/lib/analytics/track";
import { EFError } from "@/lib/api/_invoke";
import { apiBuyBillPrepay, apiCancelVoucher, apiGetVoucherPurchase } from "@/lib/api/bill-offer";
import { apiListCards, isExpired } from "@/lib/api/cards";
import type { GuestBill } from "@/lib/api/pay-bill";
import { runBankCheck } from "@/lib/api/tab";
import { apiListVouchers, isDefinitiveRefusal, isServerAnswer } from "@/lib/api/wallet";
import {
  billLeftCents,
  billOfferErrorLine,
  billOfferRequestId,
  billOfferWords,
  boughtWords,
  buyUntilAnswered,
  CARD_INSTEAD_AFTER_MS,
  errorOfCode,
  firstShow,
  newPriceOf,
  openPrepays,
  payLabel,
  pickBillOffer,
  LIVE_SAFETY_POLL_MS,
  POLL_MS,
  retryBillOffer,
  type BillOfferError,
  type BillOfferKey,
} from "@/lib/bill-offer";
import { PURCHASE_EVENT } from "@/lib/realtime/use-balance-live";
import { useLiveConnected, useLiveEvent } from "@/lib/realtime/use-live-event";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

// PREPAY INSIDE PAY BILL (Pato, 2026-11-28, MESITA-5145, item 4). On the
// Payment view, once the bill is known and before Pay: one optional box that
// offers a Prepay covering what is left to pay (the bill before tip, minus the
// credit already applied; the tip is never paid with credit). Its own bordered
// card between the quote and Pay; Prepay is a green OUTLINE button, so Pay
// stays the only filled button on the screen. While the place's offer loads a
// skeleton holds the box's space, so it never pushes a visible Pay down.

type Phase = "idle" | "processing" | "bought" | "card" | "dismissed";
type Context = { placeId: string; money: PlaceMoney | null; card: string | null };

const BOX = "border-border flex shrink-0 flex-col gap-1.5 rounded-xl border p-3 text-sm";

export type BillOfferState = {
  /** The box (or its skeleton, its bought row, its one error line). */
  box: ReactNode;
  /** Pay's label while the box matters; null keeps the screen's own. */
  label: string | null;
  /** Card pay is locked: a Prepay for this guest here is processing. */
  locked: boolean;
};

/** The box's whole life for one bill. `bill` is the bill on screen (the box
 *  is active only while it waits for the guest's answer); `refresh` re-reads
 *  the bill so the new quote applies the credit. */
export function useBillOffer(bill: GuestBill | null, refresh: () => Promise<void>): BillOfferState {
  const getSupabase = useLazyBrowserSupabase();
  // MESITA-5760: today's limit reads in the guest's language (the Offers
  // page's own line); the box's other lines are English.
  const t = usePlaceProfileT();
  const tr = useT();
  const locale = usePlaceProfileLocale();
  // MESITA-5896: a daily_limit refusal's line, built at the refusal from
  // its retry_at, so it says when buying opens again.
  const [limitLine, setLimitLine] = useState<string>("");
  const placeId = bill?.place.id ?? "";
  const billId = bill?.id ?? "";
  const active = bill?.state === "sent" && !!bill.quote;

  const [ctx, setCtx] = useState<Context | null>(null);
  const [phase, setPhase] = useState<Phase>(() => (placeId && openPrepays.get(placeId) ? "processing" : "idle"));
  const [error, setError] = useState<BillOfferError | null>(null);
  const [newPrice, setNewPrice] = useState<string | null>(null);
  const [exclude, setExclude] = useState<string[]>([]);
  const [retried, setRetried] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [partCents, setPartCents] = useState(0);
  const [now, setNow] = useState(0);
  // When this tab's Prepay started; a lock from before a reload has its own.
  const [startedAt, setStartedAt] = useState(0);
  const [reload, setReload] = useState(0);
  const checked = useRef<string | null>(null);
  const buying = useRef(false);
  // How often each request id was sent: card_failed frees the id only on its first try.
  const sends = useRef(new Map<string, number>());

  // A new bill is a new box; a Prepay still running here keeps card pay locked.
  const [forBill, setForBill] = useState(billId);
  if (forBill !== billId) {
    setForBill(billId);
    setPhase(placeId && openPrepays.get(placeId) ? "processing" : "idle");
    setError(null);
    setNewPrice(null);
    setExclude([]);
    setRetried(false);
  }

  // The place's offer and the guest's saved card, read once per place.
  useEffect(() => {
    if (!placeId) return;
    let live = true;
    const client = getSupabase();
    void Promise.all([
      apiListVouchers(client, placeId).then((r) => r.money ?? null).catch(() => null),
      apiListCards(client).then((r) => r.cards.find((c) => !isExpired(c))?.id ?? null).catch(() => null),
    ]).then(([money, card]) => {
      if (live) setCtx({ placeId, money, card });
    });
    return () => {
      live = false;
    };
  }, [placeId, getSupabase, reload]);

  const loaded = ctx?.placeId === placeId ? ctx : null;
  const money = loaded?.money ?? null;
  const card = loaded?.card ?? null;
  const left = bill ? billLeftCents(bill) : 0;
  const currency = money?.currency || bill?.currency || "mxn";
  const pickInput = money ? { remainderCents: left, sell: money.sell, catalog: money.catalog, welcomeUsed: false, exclude } : null;
  const offer = pickInput && card && prepayOnSale(money) ? pickBillOffer(pickInput) : null;
  const showing = active && phase === "idle" && offer !== null;

  useEffect(() => {
    if (showing && offer && firstShow(billId)) {
      trackEvent(getSupabase(), "pay_bill_offer_shown", { place_id: placeId, voucher: offer.voucher, bill_id: billId });
    }
  }, [showing, offer, billId, placeId, getSupabase]);

  const finish = useCallback(
    async (end: "paid" | "failed" | "expired", credited = false) => {
      const open = openPrepays.get(placeId);
      openPrepays.clear(placeId);
      if (end === "paid") {
        if (open) setPartCents(open.partCents);
        setError(credited ? "credited" : null);
        setPhase("bought");
        await refresh();
        return;
      }
      setAttempt((n) => n + 1);
      setError(end === "expired" ? "expired" : "declined");
      setPhase("card");
    },
    [placeId, refresh],
  );

  // THE STATUS READ (never a replay of the buy). The server decides: only
  // paid, failed or expired end the wait; a purchase under review reads
  // `processing` and stays waiting (MESITA-5645). One read at a time; an
  // event that lands during a read asks once more after it, so the newest
  // state is never missed. A Prepay ends once: a late answer for a purchase
  // already ended does nothing.
  const reading = useRef(false);
  const readAgain = useRef(false);
  const settle = useCallback(
    (purchaseId: string) => {
      if (reading.current) {
        readAgain.current = true;
        return;
      }
      reading.current = true;
      void (async () => {
        do {
          readAgain.current = false;
          const status = await apiGetVoucherPurchase(getSupabase(), purchaseId).catch(() => null);
          if (openPrepays.get(placeId)?.purchaseId !== purchaseId) return;
          if (status === "paid" || status === "failed" || status === "expired") {
            await finish(status);
            return;
          }
        } while (readAgain.current);
      })().finally(() => {
        reading.current = false;
      });
    },
    [placeId, finish, getSupabase],
  );

  // LIVE (MESITA-5803): while the guest's channel is joined the screen waits
  // for the `purchase` event of this Prepay and then reads it once; no timer
  // asks. An event that arrives before the buy has answered (the card
  // charged at once and the webhook beat the response) is remembered and
  // read as soon as the purchase id is known.
  const live = useLiveConnected();
  const missed = useRef(false);
  // The latest settle, so the timers below do not restart when the screen's
  // refresh changes identity.
  const settleNow = useRef(settle);
  useEffect(() => {
    settleNow.current = settle;
  }, [settle]);
  const processingNow = phase === "processing";
  useLiveEvent(PURCHASE_EVENT, (event) => {
    if (!processingNow) return;
    const open = openPrepays.get(placeId);
    if (!open) {
      missed.current = true;
      return;
    }
    if (event.resync || event.id === open.purchaseId.toLowerCase()) settle(open.purchaseId);
  });

  // While a Prepay processes: the clock for "Pay by card instead", and the
  // timed read: every POLL_MS when no event can come (the flag off, the
  // socket away), every LIVE_SAFETY_POLL_MS while joined, since a joined
  // channel can still hear nothing (MESITA-5891). Joining while it processes
  // reads once, since an event sent before the join is lost.
  useEffect(() => {
    if (phase !== "processing") return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    if (live) {
      const open = openPrepays.get(placeId);
      if (open) settleNow.current(open.purchaseId);
    }
    const poll = setInterval(
      () => {
        const open = openPrepays.get(placeId);
        if (open) settleNow.current(open.purchaseId);
      },
      live ? LIVE_SAFETY_POLL_MS : POLL_MS,
    );
    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [phase, placeId, live]);

  const buy = async () => {
    // The ref stops a second click in the same frame, before the phase is drawn.
    if (!bill || !offer || !card || phase !== "idle" || buying.current) return;
    buying.current = true;
    const client = getSupabase();
    const part = offer.to_bill_cents;
    // MESITA-5993: a lost answer keeps the attempt's request id; the buy is
    // sent again under it and its purchase answers. Only a closed purchase
    // moves to the next attempt (isDefinitiveRefusal, MESITA-5848).
    const requestId = billOfferRequestId({ billId: bill.id, voucher: offer.voucher, cardId: card, attempt });
    setError(null);
    setNewPrice(null);
    const started = Date.now();
    setNow(started);
    setStartedAt(started);
    setPhase("processing");
    missed.current = false;
    try {
      const sent = await buyUntilAnswered({
        send: () => {
          sends.current.set(requestId, (sends.current.get(requestId) ?? 0) + 1);
          return apiBuyBillPrepay(client, {
            placeId,
            requestId,
            cardId: card,
            voucher: offer.voucher as VoucherKey,
            priceCents: offer.price_cents,
            creditCents: offer.price_cents + offer.bonus_cents,
          });
        },
        lost: (err) => !(err instanceof EFError) || !isServerAnswer(err.status, err.code),
      });
      if (sent.end === "lost") {
        // Not a decline: the purchase may exist. The id stays; card pay
        // opens, and a Prepay that lands stays as credits ("expired"'s line).
        setError("expired");
        setPhase("card");
        return;
      }
      if (sent.end === "refused") return refused(sent.err, requestId);
      const r = sent.answer;
      openPrepays.set(placeId, { purchaseId: r.purchase_id, startedAt: started, voucher: offer.voucher, partCents: part });
      // An event heard before the id was known: read it now.
      if (missed.current && r.card.status === "processing") {
        missed.current = false;
        settle(r.purchase_id);
      }
      if (r.card.status === "succeeded") {
        const status = await apiGetVoucherPurchase(client, r.purchase_id).catch(() => "processing" as const);
        if (status === "paid" || status === "failed" || status === "expired") await finish(status);
        return;
      }
      if (r.card.status === "requires_action" && checked.current !== r.purchase_id) {
        checked.current = r.purchase_id;
        // The bank's check opens inline (Stripe.js on the place's account);
        // the status read goes on after it.
        await runBankCheck(r.card);
        const status = await apiGetVoucherPurchase(client, r.purchase_id).catch(() => "processing" as const);
        if (status === "paid" || status === "failed" || status === "expired") await finish(status);
      }
    } finally {
      buying.current = false;
    }
  };

  // The server refused the buy (a 4xx): its line, and the next attempt only
  // when the purchase under this id is closed.
  const refused = (err: unknown, requestId: string) => {
    if (!offer) return;
    const why = errorOfCode(err instanceof EFError ? err.code : null);
    if ((why === "place_cap" || why === "welcome_first") && !retried && pickInput) {
      // The next larger voucher, once, under the same rules (2×, never Big).
      setRetried(true);
      const next = retryBillOffer(pickInput, offer.voucher as BillOfferKey);
      const refusedCents = offer.price_cents;
      setExclude((was) => [
        ...was,
        ...Object.keys(money?.catalog ?? {}).filter((k) => k === offer.voucher || (money?.catalog[k as VoucherKey]?.price_cents ?? 0) <= refusedCents),
      ]);
      if (next) {
        setPhase("idle");
        return;
      }
      setError(why);
      setPhase("card");
      return;
    }
    if (why === "price_changed") {
      const cents = err instanceof EFError ? newPriceOf(err.body) : null;
      setNewPrice(cents !== null ? moneyLabel(cents, currency) : null);
      setError("price_changed");
      setPhase("idle");
      setReload((n) => n + 1);
      return;
    }
    const e = err instanceof EFError ? err : null;
    if (isDefinitiveRefusal(e?.status ?? null, e?.code ?? null, sends.current.get(requestId) === 1)) setAttempt((n) => n + 1);
    if (why === "daily_limit") {
      const retryAt = e && typeof e.body?.retry_at === "string" ? e.body.retry_at : null;
      const reopen = limitReopenLine(retryAt, Date.now(), locale);
      setLimitLine(t(reopen.key, reopen.values));
    }
    setError(why);
    setPhase("card");
  };

  const cardInstead = async () => {
    const open = openPrepays.get(placeId);
    if (!open) {
      setPhase("card");
      return;
    }
    try {
      const result = await apiCancelVoucher(getSupabase(), open.purchaseId);
      if (result === "credited") {
        await finish("paid", true);
        return;
      }
      openPrepays.clear(placeId);
      setAttempt((n) => n + 1);
      setPhase("card");
    } catch {
      // The cancel did not land: the Prepay may still go through, so card pay stays locked.
    }
  };

  const notNow = () => {
    if (offer) trackEvent(getSupabase(), "pay_bill_offer_dismissed", { place_id: placeId, voucher: offer.voucher, bill_id: billId });
    setPhase("dismissed");
  };

  const processing = phase === "processing";
  const owed = bill?.quote?.outside_cents ?? 0;
  const label = payLabel({ processing, bought: phase === "bought", owedCents: owed, currency }, locale);

  const place = bill?.place.name ?? tr("pay.offer.thisPlace");
  let box: ReactNode = null;
  if (!bill || (!active && !processing)) box = null;
  else if (processing) {
    const began = openPrepays.get(placeId)?.startedAt ?? startedAt;
    const armed = now - began >= CARD_INSTEAD_AFTER_MS;
    const billGone = bill.state === "expired" || bill.state === "cancelled";
    box = (
      <div className={BOX} data-bill-offer="processing">
        <p className="flex items-center gap-2" role="status">
          <Spinner size="sm" label="Confirming" />
          {tr("pay.offer.confirmingBank")}
        </p>
        {billGone ? <p className="text-destructive">{billOfferErrorLine("bill_expired", null, locale)}</p> : null}
        <button
          type="button"
          className={cn("self-start font-semibold underline underline-offset-2", !armed && "text-muted-foreground cursor-not-allowed no-underline")}
          disabled={!armed}
          onClick={() => void cardInstead()}
          data-bill-offer-card-instead
        >
          Pay by card instead
        </button>
      </div>
    );
  } else if (phase === "bought") {
    box = (
      <div className={BOX} data-bill-offer="bought">
        <p className="font-semibold text-green-700" role="status">
          {boughtWords(partCents, currency, locale)}
        </p>
        {error === "credited" ? <p className="text-muted-foreground">{billOfferErrorLine("credited", null, locale)}</p> : null}
      </div>
    );
  } else if (phase === "card" || phase === "dismissed" || (phase === "idle" && !offer && loaded)) {
    box =
      error && phase !== "dismissed" ? (
        <p className="text-destructive shrink-0 text-sm" role="alert" data-bill-offer="error">
          {error === "daily_limit" ? limitLine : billOfferErrorLine(error, newPrice, locale)}
        </p>
      ) : null;
  } else if (phase === "idle" && !loaded) {
    box = (
      <div className="shrink-0" data-bill-offer="loading">
        <Skeleton className="h-[120px] w-full rounded-xl" />
      </div>
    );
  } else if (showing && offer) {
    const words = billOfferWords(offer, currency, place, locale);
    box = (
      <section className={BOX} aria-label={words.heading} data-bill-offer="offer">
        <p className="font-semibold">{words.heading}</p>
        <p>{words.pays}</p>
        <p>{words.stays}</p>
        <p className="text-muted-foreground text-xs">{words.bonusWhen}</p>
        {error === "price_changed" ? <p className="text-destructive" role="alert">{billOfferErrorLine("price_changed", newPrice, locale)}</p> : null}
        <div className="mt-1 flex items-center gap-4">
          <button
            type="button"
            className="bg-card min-h-11 rounded-xl border-2 border-[#00D66F] px-4 font-semibold text-neutral-950 hover:bg-[#00D66F]/10"
            onClick={() => void buy()}
            data-bill-offer-prepay
          >
            {words.button}
          </button>
          <button type="button" className="min-h-11 font-semibold underline underline-offset-2" onClick={notNow} data-bill-offer-not-now>
            Not now
          </button>
        </div>
      </section>
    );
  }

  return { box, label, locked: processing };
}
