import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { moneyLabel } from "@/generated/shared/lib/money";
import { prepayOnSale } from "@/generated/shared/lib/offers";
import { getPlaceDetail } from "@/features/place";
import { Skeleton } from "@/components/skeleton";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { EdgeError } from "@/lib/edge";
import { useLocale, useT } from "@/lib/i18n/useT";
import { limitReopenLine } from "@/generated/shared/lib/limit-reopen";
import { colors, radius, space, weight } from "@/theme";

import { buyBillPrepay, cancelPrepay, firstSavedCard, readPrepayStatus, trackBillOffer } from "../api";
import { runBankCheck } from "../bank-check";
import { buyAttemptClosed } from "../buy-attempt";
import {
  billLeftCents,
  billOfferErrorLine,
  billOfferRequestId,
  billOfferWords,
  buyAnswerLost,
  buyUntilAnswered,
  CARD_INSTEAD_AFTER_MS,
  clockNow,
  endPrepay,
  errorOfCode,
  firstShow,
  openPrepays,
  pickBillOffer,
  POLL_MS,
  retryBillOffer,
  type BillOfferError,
  type OpenPrepay,
} from "../bill-offer";
import type { GuestBill } from "../visit";

const RETRY_KEYS = ["voucher_welcome", "voucher_200", "voucher_1000"] as const;

type Phase = "idle" | "processing" | "bought" | "dismissed" | "card";

/**
 * PREPAY INSIDE PAY BILL (MESITA-5145, the web's PayCodeScreen bill box): on
 * the Payment step, one optional box between the quote and Pay. It returns the
 * box and what the footer needs: Pay is locked while a Prepay processes, and
 * reads "Pay {tip}" or "Confirm" once one paid the bill.
 */
export function useBillOffer({ bill, active, refresh }: { bill: GuestBill | null; active: boolean; refresh: () => Promise<void> }): {
  box: ReactNode;
  processing: boolean;
  bought: boolean;
} {
  const billId = bill?.id ?? "";
  const placeId = bill?.place.id ?? "";
  // MESITA-5760: the limit reads in the guest's language (pay.dailyLimit…);
  // the box's other lines are English. MESITA-5896: the line, built at the
  // refusal from its retry_at, says when buying opens again.
  const t = useT();
  const locale = useLocale();
  const [limitLine, setLimitLine] = useState("");
  const line = (e: BillOfferError, price?: string | null) => (e === "daily_limit" ? limitLine || t("pay.dailyLimit") : billOfferErrorLine(e, price));
  const [phase, setPhase] = useState<Phase>(() => (placeId && openPrepays.get(placeId) ? "processing" : "idle"));
  const [error, setError] = useState<BillOfferError | null>(null);
  const [newPrice, setNewPrice] = useState<string | null>(null);
  const [exclude, setExclude] = useState<string[]>([]);
  const [retried, setRetried] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [partCents, setPartCents] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const checked = useRef<string | null>(null);
  const buying = useRef(false);
  // How often each request id was sent: card_failed frees the id only on its first try.
  const sends = useRef(new Map<string, number>());

  // A new bill is a new box.
  const [forBill, setForBill] = useState(billId);
  if (forBill !== billId) {
    setForBill(billId);
    setPhase(placeId && openPrepays.get(placeId) ? "processing" : "idle");
    setError(null);
    setNewPrice(null);
    setExclude([]);
    setRetried(false);
  }

  const context = useQuery({
    queryKey: ["bill-offer", placeId],
    queryFn: async ({ signal }) => {
      const [detail, card] = await Promise.all([getPlaceDetail(placeId, signal), firstSavedCard(signal).catch(() => null)]);
      return { money: detail?.money ?? null, card };
    },
    enabled: active && placeId.length > 0,
    staleTime: 30_000,
  });

  const money = context.data?.money ?? null;
  const card = context.data?.card ?? null;
  const left = bill ? billLeftCents(bill) : 0;
  const currency = money?.currency || bill?.currency || "mxn";
  const offer =
    money && card && prepayOnSale(money)
      ? pickBillOffer({ remainderCents: left, sell: money.sell, catalog: money.catalog, welcomeUsed: false, exclude })
      : null;
  const showing = active && phase === "idle" && offer !== null;

  useEffect(() => {
    if (showing && offer && firstShow(billId)) trackBillOffer("pay_bill_offer_shown", { place_id: placeId, voucher: offer.voucher, bill_id: billId });
  }, [showing, offer, billId, placeId]);

  // A Prepay ends once (endPrepay): the poll and the read after the card's
  // answer can both land, and only the first closes it.
  const finish = useCallback(
    async (end: "paid" | "failed" | "expired", open: OpenPrepay, credited = false) => {
      if (end === "paid") {
        setPartCents(open.partCents);
        setError(credited ? "credited" : null);
        setPhase("bought");
        await refresh();
        return;
      }
      setAttempt((n) => n + 1);
      setError(end === "expired" ? "expired" : "declined");
      setPhase("card");
    },
    [refresh],
  );
  const settle = useCallback(
    (purchaseId: string, status: string) => {
      const open = endPrepay(placeId, purchaseId, status);
      if (open) void finish(status as "paid" | "failed" | "expired", open);
    },
    [placeId, finish],
  );

  // While a Prepay processes: the clock for "Pay by card instead" and the
  // status read every 5 seconds (never a replay of the buy).
  useEffect(() => {
    if (phase !== "processing") return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const poll = setInterval(() => {
      const open = openPrepays.get(placeId);
      if (!open) return;
      void readPrepayStatus(open.purchaseId)
        .then((status) => settle(open.purchaseId, status))
        .catch(() => undefined);
    }, POLL_MS);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [phase, placeId, settle]);

  // The bill window ended while the Prepay ran: the waiter resends it.
  const billGone = phase === "processing" && !!bill && (bill.state === "expired" || bill.state === "cancelled");

  const buy = async () => {
    // The ref stops a second tap in the same frame, before the phase is drawn.
    if (!bill || !offer || !card || phase !== "idle" || buying.current) return;
    buying.current = true;
    const part = offer.to_bill_cents;
    // MESITA-5993: one request id per bill, voucher, card and attempt. A lost
    // answer keeps it: the buy is sent again under it and its purchase
    // answers; only a closed purchase moves to the next attempt.
    const requestId = billOfferRequestId({ billId: bill.id, voucher: offer.voucher, cardId: card, attempt });
    setError(null);
    setNewPrice(null);
    setPhase("processing");
    setNow(clockNow());
    try {
      const sent = await buyUntilAnswered({
        send: () => {
          sends.current.set(requestId, (sends.current.get(requestId) ?? 0) + 1);
          return buyBillPrepay({
            placeId,
            requestId,
            cardId: card,
            voucher: offer.voucher,
            priceCents: offer.price_cents,
            creditCents: offer.price_cents + offer.bonus_cents,
          });
        },
        lost: (err) => !(err instanceof EdgeError) || buyAnswerLost(err.status, err.code),
      });
      if (sent.end === "lost") {
        // Not a decline: the purchase may exist. The id stays, so a later
        // buy for this bill reads the same purchase; card pay opens, and a
        // Prepay that lands stays as credits ("expired"'s line says so).
        setError("expired");
        setPhase("card");
        return;
      }
      if (sent.end === "refused") return refused(sent.err, requestId);
      const { purchaseId, card: step } = sent.answer;
      openPrepays.set(placeId, { purchaseId, startedAt: clockNow(), voucher: offer.voucher, partCents: part });
      if (step.status === "succeeded") {
        // MESITA-5993: the card's "succeeded" is not the purchase's "paid":
        // the purchase says so, or the box stays processing and the poll reads on.
        const status = await readPrepayStatus(purchaseId).catch(() => "processing" as const);
        settle(purchaseId, status);
        return;
      }
      if (step.status === "requires_action" && checked.current !== purchaseId) {
        checked.current = purchaseId;
        // The bank's check opens inline; the status read goes on after it.
        await runBankCheck(step).catch(() => undefined);
        const status = await readPrepayStatus(purchaseId).catch(() => "processing" as const);
        settle(purchaseId, status);
      }
    } finally {
      buying.current = false;
    }
  };

  // The server refused the buy (a 4xx): its line, and the next attempt only
  // when the purchase under this id is closed (buyAttemptClosed, MESITA-5848).
  const refused = (err: unknown, requestId: string) => {
    if (!offer) return;
    const code = err instanceof EdgeError ? err.code : "declined";
    const why = errorOfCode(code);
    if ((why === "place_cap" || why === "welcome_first") && !retried) {
      // The next larger voucher, once, under the same rules (2×, never Big).
      const input = money ? { remainderCents: left, sell: money.sell, catalog: money.catalog, welcomeUsed: false, exclude } : null;
      const next = input ? retryBillOffer(input, offer.voucher) : null;
      setRetried(true);
      // As retryBillOffer: the refused voucher and every one no larger are out.
      const refusedCents = offer.price_cents;
      setExclude((was) => [...was, ...RETRY_KEYS.filter((k) => k === offer.voucher || (money?.catalog[k]?.price_cents ?? 0) <= refusedCents)]);
      if (next) {
        setPhase("idle");
        return;
      }
      setError(why);
      setPhase("card");
      return;
    }
    if (why === "price_changed") {
      const cents = err instanceof EdgeError ? priceOf(err.body) : null;
      setNewPrice(cents !== null ? moneyLabel(cents, currency) : null);
      setError("price_changed");
      setPhase("idle");
      void context.refetch();
      return;
    }
    if (buyAttemptClosed(code, sends.current.get(requestId) === 1)) setAttempt((n) => n + 1);
    if (why === "daily_limit") {
      const retryAt = err instanceof EdgeError && typeof err.body.retry_at === "string" ? err.body.retry_at : null;
      const reopen = limitReopenLine(retryAt, Date.now(), locale);
      setLimitLine(t(`pay.${reopen.key}`, reopen.values));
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
      const result = await cancelPrepay(open.purchaseId);
      if (result === "credited") {
        const ended = endPrepay(placeId, open.purchaseId, "paid");
        if (ended) await finish("paid", ended, true);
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
    if (offer) trackBillOffer("pay_bill_offer_dismissed", { place_id: placeId, voucher: offer.voucher, bill_id: billId });
    setPhase("dismissed");
  };

  const place = bill?.place.name ?? "this place";
  let box: ReactNode = null;
  // A Prepay still processing keeps its box when the bill stops waiting.
  if (!bill || (!active && phase !== "processing")) box = null;
  else if (phase === "processing") {
    const open = openPrepays.get(placeId);
    const waited = open ? now - open.startedAt : 0;
    const armed = waited >= CARD_INSTEAD_AFTER_MS;
    box = (
      <View style={styles.box} testID="bill-offer">
        <View style={styles.processing}>
          <Spinner />
          <Text role="small">{t("pay.offer.confirmingBank")}</Text>
        </View>
        {billGone || error ? <Text role="small" tone="danger">{billOfferErrorLine(billGone ? "bill_expired" : (error ?? "bill_expired"))}</Text> : null}
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: !armed }} disabled={!armed} onPress={() => void cardInstead()}>
          <Text role="small" tone={armed ? "ink" : "muted"} style={styles.link}>Pay by card instead</Text>
        </Pressable>
      </View>
    );
  } else if (phase === "bought") {
    box = (
      <View style={styles.box} testID="bill-offer">
        <Text role="small">{`✓ Credits bought · ${moneyLabel(partCents, currency)} applied to this bill`}</Text>
        {error === "credited" ? <Text role="small" tone="muted">{billOfferErrorLine("credited")}</Text> : null}
      </View>
    );
  } else if (phase === "card" || (phase === "idle" && !offer && error)) {
    box = error ? <Text role="small" tone="danger" testID="bill-offer-line">{line(error, newPrice)}</Text> : null;
  } else if (phase === "idle" && placeId && context.isLoading) {
    // Holds the box's space while the place's offer loads; a bill with no
    // place, or a read that failed, shows no box.
    box = <Skeleton style={styles.skeleton} />;
  } else if (showing && offer) {
    const words = billOfferWords(offer, currency, place);
    box = (
      <View style={styles.box} testID="bill-offer">
        <Text role="small" style={styles.heading}>{words.heading}</Text>
        <Text role="small">{words.pays}</Text>
        <Text role="small">{words.stays}</Text>
        <Text role="caption" tone="muted">{words.bonusWhen}</Text>
        {error ? <Text role="small" tone="danger">{line(error, newPrice)}</Text> : null}
        <View style={styles.buttons}>
          <Pressable accessibilityRole="button" accessibilityLabel={words.button} onPress={() => void buy()} style={({ pressed }) => [styles.outline, pressed && styles.pressed]}>
            <Text role="label">{words.button}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={notNow} hitSlop={8}>
            <Text role="small" tone="muted" style={styles.link}>Not now</Text>
          </Pressable>
        </View>
      </View>
    );
  }
  return { box, processing: phase === "processing", bought: phase === "bought" };
}

/** The new price a `price_changed` refusal carries, when it carries one. */
function priceOf(body: Record<string, unknown>): number | null {
  const direct = body.price_cents;
  if (typeof direct === "number") return direct;
  const lines = body.lines;
  if (Array.isArray(lines)) {
    const first = lines[0] as { price_cents?: unknown } | undefined;
    if (first && typeof first.price_cents === "number") return first.price_cents;
  }
  return null;
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, padding: space.md, gap: space.xs },
  heading: { fontWeight: weight.semibold },
  skeleton: { height: 132, borderRadius: radius.xl },
  processing: { flexDirection: "row", alignItems: "center", gap: space.sm },
  buttons: { flexDirection: "row", alignItems: "center", gap: space.md, marginTop: space.xs },
  // Prepay's green outline: Pay stays the only filled button on the screen.
  outline: { flex: 1, minHeight: 44, borderRadius: radius.lg, borderWidth: 2, borderColor: colors.pay, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center" },
  link: { textDecorationLine: "underline" },
  pressed: { opacity: 0.8 },
});
