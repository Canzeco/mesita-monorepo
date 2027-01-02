import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Platform, Pressable, StyleSheet, View } from "react-native";
import { PlatformPay, PlatformPayButton } from "@/lib/stripe-sdk";

import { creditsOwedBy } from "@/generated/shared/lib/credits-help";
import { moneyLabel } from "@/generated/shared/lib/money";
import { prepaySplitWords } from "@/generated/shared/lib/offers";
import type { VoucherKey } from "@/generated/shared/place-detail";
import { Button } from "@/components/button";
import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Screen } from "@/components/screen";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { getPlaceDetail, linesTotal, paidPurchases, placeDetailKey } from "@/features/place";
import { WALLET_KEY } from "@/features/wallet";
import { EdgeError } from "@/lib/edge";
import { env } from "@/lib/env";
import { useLocale, useT } from "@/lib/i18n/useT";
import { LIVE, useLiveConnected, useLiveEvent, wakeableSleep } from "@/lib/realtime";
import { limitReopenLine } from "@/generated/shared/lib/limit-reopen";
import { colors, radius, space } from "@/theme";

import {
  BUY_REFUSAL,
  buyVoucher,
  buyVoucherExpress,
  cancelPrepay,
  type ChargedCard,
  checkPayment,
  expressSetup,
  payCard,
  readPrepayStatus,
  replayVoucherBuy,
} from "../voucher-api";
import { runBankCheck } from "../bank-check";
import {
  buyAnswerEarlier,
  buyAttemptClosed,
  buyAttemptKey,
  buyAttempts,
  EARLIER_WENT_THROUGH,
  earlierWentThroughMessage,
  waitForPurchase,
} from "../buy-attempt";
import { mayPay, PAY_UNKNOWN, type PayCheck, payTruthView } from "../pay-truth";
import { payWithWallet, phoneWallet } from "../wallet-pay";
import { showWalletSheet, walletReady } from "../wallet-sheet";

// BUY CREDITS WITH A SAVED CARD (MESITA-5430; the web's Offers checkout,
// MESITA-4065: "the Offers page is the checkout ... a guest with no card adds
// one in the app first"). One to five of a voucher (MESITA-7238), the guest's card, Pay; the bank's
// check when it asks; then the purchase's status until it is paid, and the
// place's Loyalty Card. Every amount is the server's catalog line, sent back
// as `expected_cents` so a moved price is refused before any charge. Only a
// paid purchase leaves for the Loyalty Card (MESITA-5645): one still
// undecided keeps the screen, and its request id.
//
// APPLE PAY / GOOGLE PAY (MESITA-5842): when this phone's wallet is ready and
// the server says yes (consumer-express-pay-setup: Admin › Offers' switch and
// the voucher's gates), the wallet button pays the same voucher on ONE
// PaymentIntent the server opens for its own amount (wallet-pay.ts). Apple
// Pay also needs the build's merchant id (MESITA-5914). The saved card stays.
//
// A PURCHASE STILL UNDECIDED SAYS WHAT IS TRUE (MESITA-7728). When the status
// reads run out, or the screen opens again on a purchase the server named,
// the server is asked what happened to the money (checkPayment, a read that
// writes nothing) and the screen draws that state (pay-truth.ts): charged and
// confirmed, charged and not confirmed yet, not charged, or "Mesita is
// checking". While the answer is not "not charged", nothing on the screen
// pays: no Pay button, no wallet button. It works the same with Payments on
// or off; the wallet's routes keep this screen for a guest mid-purchase.
// "Finish payment" sends the purchase's OWN request id again, with the card it
// was started with (finish), never a key rebuilt from the card and price on
// screen. A purchase started with Apple Pay or Google Pay cannot be finished
// from here (its sheet is never shown twice): it draws "Check again".

/** How long a processing purchase is read before the screen stops waiting. */
const POLL_MS = 2_000;
const POLL_FOR_MS = 60_000;
/** With the guest's Realtime channel joined (MESITA-5814) the purchase's
 *  `purchase` event reads the status at once; this slow read is only the
 *  safety net for an event that never came. */
const LIVE_POLL_MS = 10_000;

type Phase = "idle" | "paying" | "waiting";

export function BuyScreen({ placeId, voucher, qty, name }: { placeId: string; voucher: string; qty: number; name: string }) {
  const { guestId } = useSession();
  const router = useRouter();
  const t = useT();
  const locale = useLocale();
  const dailyLimitLine = (err: unknown) => {
    const retryAt = err instanceof EdgeError && typeof err.body.retry_at === "string" ? err.body.retry_at : null;
    const line = limitReopenLine(retryAt, Date.now(), locale);
    return t(`pay.${line.key}`, line.values);
  };
  // Several that don't fit may fit as fewer (MESITA-7238).
  const refusalLine = (code: string | null, err: unknown): string =>
    code === "daily_limit" ? dailyLimitLine(err) : code === "place_cap" && qty > 1 ? t("pay.buy.tryFewer") : (code && BUY_REFUSAL[code]) || BUY_REFUSAL.failed;
  const client = useQueryClient();
  const detail = useQuery({ queryKey: placeDetailKey(placeId), queryFn: ({ signal }) => getPlaceDetail(placeId, signal) });
  const card = useQuery({ queryKey: ["pay-card"], queryFn: ({ signal }) => payCard(signal) });
  const rereadCard = card.refetch;
  // Back from Add a card: read the card again.
  useFocusEffect(
    useCallback(() => {
      void rereadCard();
    }, [rereadCard]),
  );
  // MESITA-7728: opened on a purchase left undecided, it starts by asking.
  const [phase, setPhase] = useState<Phase>(() => (buyAttempts.heldAt(guestId, placeId, voucher, qty) ? "waiting" : "idle"));
  const [error, setError] = useState<string | null>(null);
  // MESITA-7728: what the server said is true about an undecided purchase.
  // `cardId`: the saved card the purchase was sent with, null for a wallet.
  const [truth, setTruth] = useState<{ purchaseId: string; key: string; requestId: string; charged: ChargedCard | null; cardId: string | null; check: PayCheck } | null>(null);
  const paying = useRef(false);
  // MESITA-5848: the status reads stop when the screen goes away; nothing
  // navigates or sets state from a screen the guest already left.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  // LIVE (MESITA-5814, the web's MESITA-5803): while the channel is joined
  // the wait between status reads is long, and the purchase's own event (or
  // a credit at this place, or a re-read after time away) ends it at once.
  // Without the channel the reads are every POLL_MS, as before.
  const live = useLiveConnected();
  const liveRef = useRef(live);
  useEffect(() => {
    liveRef.current = live;
  }, [live]);
  const [waker] = useState(() => wakeableSleep());
  const waitingId = useRef<string | null>(null);
  useLiveEvent(LIVE.purchase, (event) => {
    if (event.resync || (waitingId.current !== null && event.id === waitingId.current)) waker.wake();
  });
  useLiveEvent(LIVE.balance, (event) => {
    if (event.resync || event.id === placeId.toLowerCase()) waker.wake();
  });
  useEffect(() => {
    // The channel joined or dropped mid-wait: read now, then wait by the
    // new rule.
    waker.wake();
  }, [live, waker]);

  // `earlier` (MESITA-5848): the tap was answered by an earlier purchase of
  // this voucher (one this app left undecided, or one the server resumed
  // after a restart) that went through meanwhile: not a fresh "Paid". Its
  // credit shows on the place's card, where the screen goes. The paid id is
  // noted for the Offers screen, which clears its pick on it (MESITA-5886).
  // MESITA-5906: `charged` names the card an earlier purchase charged.
  const done = useCallback(
    (purchaseId: string, earlier: boolean, charged: ChargedCard | null = null) => {
      paidPurchases.note(placeId, purchaseId);
      void client.invalidateQueries({ queryKey: WALLET_KEY });
      void client.invalidateQueries({ queryKey: placeDetailKey(placeId) });
      if (!alive.current) return;
      if (earlier) Alert.alert(EARLIER_WENT_THROUGH.title, earlierWentThroughMessage(charged));
      router.replace({ pathname: "/wallet/place/[id]", params: { id: placeId } });
    },
    [client, placeId, router],
  );
  // The attempt is over: its request id is freed. Only its own: a late answer
  // never ends the attempt after it.
  const endAttempt = useCallback((key: string, requestId: string) => buyAttempts.end(key, requestId), []);
  // MESITA-7728: the server says what is true about this purchase's money.
  // Confirmed leaves for the place's card; an end with nothing charged frees
  // the request id; anything else keeps it, held, and the screen says so. A
  // read that failed is "Mesita is checking", never a guess.
  const showTruth = useCallback(
    async (purchaseId: string, key: string, requestId: string, earlier: boolean, charged: ChargedCard | null, cardId: string | null) => {
      const kept = { guestId, purchaseId, placeId, voucher, qty, name, cardId };
      const check = await checkPayment(purchaseId).catch(() => PAY_UNKNOWN);
      if (!alive.current) return buyAttempts.hold(key, requestId, kept);
      if (check.truth === "confirmed") {
        endAttempt(key, requestId);
        return done(purchaseId, earlier, charged);
      }
      if (payTruthView(check, true).over) endAttempt(key, requestId);
      else buyAttempts.hold(key, requestId, kept);
      setError(null);
      setTruth({ purchaseId, key, requestId, charged, cardId, check });
      setPhase("idle");
    },
    [done, endAttempt, guestId, name, placeId, qty, voucher],
  );
  // Back on a purchase left undecided: asked at once, so the screen
  // never opens with a Pay button on money whose fate is not known.
  useFocusEffect(
    useCallback(() => {
      if (paying.current) return;
      const kept = buyAttempts.heldAt(guestId, placeId, voucher, qty);
      if (!kept) return;
      void showTruth(kept.purchase.purchaseId, kept.key, kept.id, true, null, kept.purchase.cardId);
    }, [guestId, placeId, qty, showTruth, voucher]),
  );
  const paid = (key: string, requestId: string, purchaseId: string, earlier: boolean, charged: ChargedCard | null = null) => {
    endAttempt(key, requestId);
    done(purchaseId, earlier, charged);
  };

  const money = detail.data?.money;
  const line = money?.catalog[voucher as VoucherKey];
  // What the guest pays and gets in all; `line` stays one unit, which the
  // server checks and multiplies.
  const total = line ? linesTotal(line, qty) : null;
  const currency = money?.currency ?? "mxn";
  const onSale = !!money && money.sell.includes(voucher as VoucherKey) && money.vouchers_on_sale !== false;
  const testMode = money?.test_mode === true;
  // Apple Pay is never asked of the phone without the build's merchant id.
  const canAskWallet = Platform.OS === "android" || (Platform.OS === "ios" && !!env.appleMerchantId);
  const deviceWallet = useQuery({
    queryKey: ["wallet-ready", testMode],
    queryFn: () => walletReady(testMode),
    enabled: canAskWallet && !!money,
    staleTime: Infinity,
  });
  const setup = useQuery({
    queryKey: ["express-setup", placeId, voucher, qty],
    queryFn: ({ signal }) => expressSetup({ placeId, voucher, qty }, signal).catch(() => null),
    enabled: deviceWallet.data === true && onSale && !!line,
  });
  const wallet = phoneWallet({ os: Platform.OS, appleMerchantId: env.appleMerchantId, deviceReady: deviceWallet.data === true, setup: setup.data });

  if (detail.isError && !detail.data) {
    return (
      <Screen center>
        <ErrorState title={t("pay.buy.loadFailed")} message={t("pay.checkConnection")} onRetry={() => void detail.refetch()} />
      </Screen>
    );
  }
  if (!detail.data || card.isPending) {
    return (
      <Screen>
        <Skeleton style={styles.bone} />
        <Skeleton style={styles.cardBone} />
      </Screen>
    );
  }

  // MESITA-7728: what the screen says about an undecided purchase, and
  // whether anything on it may pay (pay-truth.ts decides, never this screen).
  // Only a card purchase can be finished from here, by its own request id.
  const said = truth ? payTruthView(truth.check, truth.cardId !== null) : null;
  const blocked = !!said && !mayPay(said.next);

  // `cardId`: the saved card this purchase was sent with; null for a wallet.
  const waitFor = async (purchaseId: string, key: string, requestId: string, earlier: boolean, charged: ChargedCard | null, cardId: string | null) => {
    const kept = { guestId, purchaseId, placeId, voucher, qty, name, cardId };
    setPhase("waiting");
    waitingId.current = purchaseId.toLowerCase();
    const end = await waitForPurchase({
      read: () => readPrepayStatus(purchaseId),
      alive: () => alive.current,
      // Asked each wait; the loop caps each at the time left (MESITA-5936).
      everyMs: () => (liveRef.current ? LIVE_POLL_MS : POLL_MS),
      forMs: POLL_FOR_MS,
      sleep: waker.sleep,
    }).finally(() => {
      if (waitingId.current === purchaseId.toLowerCase()) waitingId.current = null;
    });
    // The screen went away: the attempt keeps its request id, held as
    // undecided; nothing else.
    if (end === "left") return buyAttempts.hold(key, requestId, kept);
    if (end === "bought") {
      endAttempt(key, requestId);
      return done(purchaseId, earlier, charged);
    }
    if (end === "failed") {
      endAttempt(key, requestId);
      setError(BUY_REFUSAL.failed);
      setPhase("idle");
      return;
    }
    // STILL UNDECIDED IS NOT BOUGHT (MESITA-5645): the bank has not answered,
    // or the purchase is under review and was never paid. The screen stays
    // and says so; the attempt keeps its request id, so Pay reads this same
    // purchase again and cannot start a second one.
    // MESITA-7728: and the server says what is true about the money.
    buyAttempts.hold(key, requestId, kept);
    await showTruth(purchaseId, key, requestId, earlier, charged, cardId);
  };

  const pay = async () => {
    // The ref stops a second tap in the same frame, before the phase is drawn.
    // MESITA-7728: and nothing pays while the money's fate is not "not charged".
    if (phase !== "idle" || paying.current || blocked) return;
    const cardId = card.data?.id;
    if (!line || !cardId) return;
    paying.current = true;
    // One request id per place, voucher, quantity, card and price (buy-attempt.ts): a
    // retry after an unknown outcome, or while the purchase is undecided,
    // carries the same one, so it never charges twice. It is not the screen's:
    // leaving and coming back sends the same id.
    const key = buyAttemptKey({ guestId, placeId, voucher, qty, cardId, priceCents: line.price_cents });
    const attempt = buyAttempts.take(key, () => Crypto.randomUUID());
    const firstTry = attempt.tries === 1;
    const heldAtTap = attempt.held;
    setError(null);
    setTruth(null);
    setPhase("paying");
    try {
      const { purchaseId, card: step, earlier: resumed, resumed: twin, chargedCard } = await buyVoucher({
        placeId,
        requestId: attempt.id,
        cardId,
        voucher,
        qty,
        priceCents: line.price_cents,
        creditCents: line.credit_cents,
      });
      // A held attempt (an earlier try left it undecided) or the server's
      // resume of an open purchase is an earlier purchase, never this tap's.
      // A retry after a refusal is not held: its success is this tap's charge.
      const earlier = buyAnswerEarlier(resumed, heldAtTap);
      if (step.status === "succeeded") return paid(key, attempt.id, purchaseId, earlier, chargedCard);
      if (step.status === "requires_action") await runBankCheck(step).catch(() => undefined);
      // MESITA-7728: a twin the server resumed has its own request id, which
      // this phone never had: held with no card, it is only ever checked.
      // MESITA-7791: also one that had no PaymentIntent yet (`twin` without
      // `earlier`), which this tap charged: Finish payment is never drawn.
      await waitFor(purchaseId, key, attempt.id, earlier, chargedCard, twin || resumed ? null : cardId);
    } catch (err) {
      const code = err instanceof EdgeError ? err.code : null;
      // MESITA-5848: only a closed purchase frees the request id; any other
      // refusal keeps it and says its line.
      if (buyAttemptClosed(code, firstTry)) endAttempt(key, attempt.id);
      if (code === "price_changed" || code === "place_cap" || code === "guest_cap") void detail.refetch();
      if (code === "card_not_found") void card.refetch();
      if (!alive.current) return;
      // MESITA-5760: the limit reads in the guest's language; MESITA-5896:
      // with when buying opens again, from the refusal's retry_at.
      setError(refusalLine(code, err));
      setPhase("idle");
    } finally {
      paying.current = false;
    }
  };

  const payWallet = async () => {
    if (!line || !wallet || !setup.data?.available || phase !== "idle" || paying.current || blocked) return;
    paying.current = true;
    const how = setup.data;
    // Its own attempt: a wallet purchase never shares a card's request id, nor
    // another guest's on this phone (the key carries the guest).
    const key = buyAttemptKey({ guestId, placeId, voucher, qty, cardId: `wallet:${wallet}`, priceCents: line.price_cents });
    const attempt = buyAttempts.take(key, () => Crypto.randomUUID());
    const firstTry = attempt.tries === 1;
    const heldAtTap = attempt.held;
    setError(null);
    setPhase("paying");
    try {
      const end = await payWithWallet({
        open: () => buyVoucherExpress({ placeId, requestId: attempt.id, voucher, qty, priceCents: line.price_cents, creditCents: line.credit_cents }),
        sheet: (step) => showWalletSheet(step, { country: how.country, currency: how.currency, label: how.label, testEnv: testMode }),
        cancel: cancelPrepay,
      });
      if (end.end === "paid") return paid(key, attempt.id, end.purchaseId, buyAnswerEarlier(end.earlier, heldAtTap));
      // Undecided, or the settle's answer was lost after the sheet confirmed
      // (MESITA-5929): the purchase's own status decides, never "failed".
      if (end.end === "waiting") return await waitFor(end.purchaseId, key, attempt.id, buyAnswerEarlier(end.earlier, heldAtTap), null, null);
      // The sheet closed, broke, or the wallet's card was declined:
      // payWithWallet already cancelled the server's PaymentIntent and
      // released its hold, so the card path is free at once.
      if (end.released) endAttempt(key, attempt.id);
      if (!alive.current) return;
      if (end.end === "declined") setError(BUY_REFUSAL.wallet_declined);
      if (end.end === "failed") setError(BUY_REFUSAL.failed);
      setPhase("idle");
    } catch (err) {
      const code = err instanceof EdgeError ? err.code : null;
      if (buyAttemptClosed(code, firstTry)) endAttempt(key, attempt.id);
      if (code === "price_changed" || code === "place_cap" || code === "guest_cap") void detail.refetch();
      if (code === "disabled") void setup.refetch();
      if (!alive.current) return;
      setError(refusalLine(code, err));
      setPhase("idle");
    } finally {
      paying.current = false;
    }
  };

  const recheck = () => {
    if (!truth || phase !== "idle" || paying.current) return;
    setPhase("waiting");
    void showTruth(truth.purchaseId, truth.key, truth.requestId, true, truth.charged, truth.cardId);
  };

  // FINISH PAYMENT (MESITA-7728): the purchase the server says waits on the
  // guest is asked again by ITS OWN request id and the card it was sent with,
  // whatever card or price the screen shows now. The server answers from that
  // purchase (the bank's check, or where it stands) and never opens another:
  // no price goes with it. A wallet purchase never gets here.
  const finish = async () => {
    if (!truth || phase !== "idle" || paying.current) return;
    const { purchaseId: heldId, key, requestId, charged, cardId } = truth;
    if (cardId === null) return recheck();
    paying.current = true;
    setError(null);
    setTruth(null);
    setPhase("paying");
    try {
      const { purchaseId, card: step, chargedCard } = await replayVoucherBuy({ placeId, requestId, cardId, voucher, qty });
      if (step.status === "succeeded") return paid(key, requestId, purchaseId, true, chargedCard ?? charged);
      if (step.status === "requires_action") await runBankCheck(step).catch(() => undefined);
      await waitFor(purchaseId, key, requestId, true, chargedCard ?? charged, cardId);
    } catch (err) {
      const code = err instanceof EdgeError ? err.code : null;
      // The server closed it (a decline, or it was cancelled): over, not charged.
      if (buyAttemptClosed(code, false)) {
        endAttempt(key, requestId);
        if (!alive.current) return;
        setError(refusalLine(code, err));
        setPhase("idle");
        return;
      }
      // No sure answer: the server says what is true, and the id is kept.
      await showTruth(heldId, key, requestId, true, charged, cardId);
      if (alive.current && err instanceof EdgeError && err.kind === "refusal") setError(refusalLine(code, err));
    } finally {
      paying.current = false;
    }
  };

  const busy = phase !== "idle";
  // The wallet's own button (Apple's and Google's rules: their mark, their
  // words), above the saved card.
  const walletButton =
    wallet && total && onSale && !said ? (
      <PlatformPayButton
        type={PlatformPay.ButtonType.Buy}
        borderRadius={radius.lg}
        disabled={busy}
        accessibilityLabel={`${wallet === "apple_pay" ? "Apple Pay" : "Google Pay"}, ${moneyLabel(total.price_cents, currency)}`}
        onPress={() => void payWallet()}
        style={styles.wallet}
      />
    ) : null;
  return (
    <Screen
      footer={
        said && said.next !== "buy_again" ? (
          // MESITA-7728: one state, one button, and it pays only to finish a
          // purchase the server says was not charged.
          said.next === "finish" ? (
            <Button label={t("pay.truth.finish")} busy={busy} onPress={() => void finish()} />
          ) : said.next === "check_again" ? (
            <Button label={t("pay.truth.checkAgain")} kind="secondary" busy={busy} onPress={recheck} />
          ) : (
            <Button label={t("pay.bill.done")} kind="secondary" onPress={() => router.back()} />
          )
        ) : card.data ? (
          <>
            {walletButton}
            <Button
              label={phase === "waiting" ? t("pay.label.confirming") : total ? t("pay.offer.payAmount", { amount: moneyLabel(total.price_cents, currency) }) : t("app.label.pay")}
              busy={busy}
              disabled={!line || !onSale}
              onPress={() => void pay()}
            />
            <Text role="caption" tone="muted" style={styles.center}>{t("pay.buy.spentInPerson")}</Text>
          </>
        ) : card.isError ? (
          // MESITA-5993: a failed read is not "no card": read it again.
          <>
            {walletButton}
            <Button label={t("pay.checkoutRetry")} kind="secondary" busy={card.isFetching} onPress={() => void card.refetch()} />
          </>
        ) : (
          <>
            {walletButton}
            <Button label={t("pay.label.addACard")} onPress={() => router.push("/add-card")} />
          </>
        )
      }
    >
      {money?.test_mode ? <Text role="small">{t("tickets.testModeLine")}</Text> : null}
      <View style={styles.panel}>
        <Text role="small" tone="muted">{detail.data.name}</Text>
        <Text role="title">{`${qty > 1 ? `${qty} × ` : ""}${name || t("app.label.credits")}`}</Text>
        {total ? (
          <>
            <Text role="body">{`${prepaySplitWords(total, currency, locale)}.`}</Text>
            <View style={styles.rows}>
              <Row label={t("pay.label.youPay")} value={moneyLabel(total.price_cents, currency)} />
              <Row label={t("pay.label.youGet")} value={moneyLabel(total.credit_cents, currency)} />
            </View>
          </>
        ) : (
          <Text role="body">{t("pay.buy.notPriced")}</Text>
        )}
        {/* Who sells and owes the credit, in the panel every way to pay shares
            (Pato, MESITA-7246). */}
        <Text role="small" tone="muted" testID="buy-owed-by">{creditsOwedBy(locale, detail.data.name)}</Text>
        {!onSale && line ? <Text role="small" tone="danger">{t("pay.buy.notOnSale")}</Text> : null}
      </View>
      <View style={styles.panel}>
          <Text role="strong">{t("pay.buy.payWith")}</Text>
          {card.data ? (
            <View style={styles.cardRow}>
              <Icon name="card" size={20} />
              <Text role="label" style={styles.flex}>{`${card.data.brand.toUpperCase()} •••• ${card.data.last4}`}</Text>
              <Pressable accessibilityRole="button" onPress={() => router.push("/pay/methods")} style={styles.change}>
                <Text role="label">{t("pay.label.change")}</Text>
              </Pressable>
            </View>
          ) : card.isError ? (
            <Text role="small" tone="danger" accessibilityRole="alert">{`${t("pay.buy.cardFailed")} ${t("pay.checkConnection")}`}</Text>
          ) : (
            <Text role="small" tone="muted">{t("pay.buy.addCardLine")}</Text>
          )}
        </View>
      {phase === "waiting" && !said ? <Text role="small" tone="muted">{t("pay.truth.checking")}</Text> : null}
      {said ? (
        <View style={styles.panel} accessibilityRole="alert" testID={`pay-truth-${truth?.check.truth ?? ""}`}>
          <Text role="strong">{t(said.title)}</Text>
          <Text role="small">{t(said.line)}</Text>
        </View>
      ) : null}
      {error ? (
        <Text role="small" tone="danger" accessibilityRole="alert">{error}</Text>
      ) : null}
    </Screen>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text role="small" tone="muted">{label}</Text>
      <Text role="numeric">{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { textAlign: "center" },
  panel: { backgroundColor: colors.paper, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, padding: space.lg, gap: space.sm },
  rows: { gap: space.xs, marginTop: space.xs },
  row: { flexDirection: "row", justifyContent: "space-between" },
  change: { minHeight: 44, justifyContent: "center", paddingHorizontal: space.sm },
  cardRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  wallet: { height: 48 },
  bone: { height: 160, borderRadius: radius.panel },
  cardBone: { height: 88, borderRadius: radius.panel },
});
