import i18n from "@/lib/i18n/config";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Platform, Pressable, StyleSheet, View } from "react-native";
import { PlatformPay, PlatformPayButton } from "@stripe/stripe-react-native";

import { creditsOwedBy } from "@/generated/shared/lib/credits-help";
import { moneyLabel } from "@/generated/shared/lib/money";
import { prepaySplitWords, specialBuyable } from "@/generated/shared/lib/offers";
import { isSpecialVoucher } from "@/generated/shared/money-state";
import type { VoucherKey } from "@/generated/shared/place-detail";
import { Button } from "@/components/button";
import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Screen } from "@/components/screen";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { getPlaceDetail, type HeldSpecial, heldSpecials, linesTotal, paidPurchases, useHeldSpecials, usePlaceSpecial } from "@/features/place";
import { EdgeError } from "@/lib/edge";
import { env } from "@/lib/env";
import { useLocale, useT } from "@/lib/i18n/useT";
import { LIVE, useLiveConnected, useLiveEvent, wakeableSleep } from "@/lib/realtime";
import { limitReopenLine } from "@/generated/shared/lib/limit-reopen";
import { colors, radius, space } from "@/theme";

import { BUY_REFUSAL, buyVoucher, buyVoucherExpress, cancelPrepay, type ChargedCard, expressSetup, payCard, readPrepayStatus, replayVoucherBuy } from "../api";
import { runBankCheck } from "../bank-check";
import { buyUndecided, buyUnits, checkHeldBuy } from "../special-buy";
import {
  buyAnswerEarlier,
  buyAttemptClosed,
  buyAttemptKey,
  buyAttempts,
  EARLIER_WENT_THROUGH,
  earlierWentThroughMessage,
  STILL_CONFIRMING,
  waitForPurchase,
} from "../buy-attempt";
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

/** How long a processing purchase is read before the screen stops waiting. */
const POLL_MS = 2_000;
const POLL_FOR_MS = 60_000;
/** With the guest's Realtime channel joined (MESITA-5814) the purchase's
 *  `purchase` event reads the status at once; this slow read is only the
 *  safety net for an event that never came. */
const LIVE_POLL_MS = 10_000;

type Phase = "idle" | "paying" | "waiting";

export function BuyScreen({ placeId, voucher, qty: askedQty, name }: { placeId: string; voucher: string; qty: number; name: string }) {
  // A SPECIAL VOUCHER (MESITA-7727): one unit, alone, whatever the address
  // asked. Its price and whether it is on sale come from the place's Special
  // rows, read fresh; the place read knows nothing about it.
  const isSpecial = isSpecialVoucher(voucher);
  const qty = useMemo(() => buyUnits(voucher, askedQty), [voucher, askedQty]);
  const special = usePlaceSpecial(placeId, isSpecial);
  // Its purchase still undecided: the guest's own hold can take the row off
  // the list, so the row it was bought with is what this screen shows, and
  // Pay checks that purchase (checkHeld), whatever the list says now.
  const { guestId } = useSession();
  const held = useHeldSpecials(placeId).find((h) => h.row.voucher === voucher);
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
  const detail = useQuery({ queryKey: ["place-detail", placeId], queryFn: ({ signal }) => getPlaceDetail(placeId, signal) });
  const card = useQuery({ queryKey: ["pay-card"], queryFn: ({ signal }) => payCard(signal) });
  const rereadCard = card.refetch;
  // Back from Add a card: read the card again.
  useFocusEffect(
    useCallback(() => {
      void rereadCard();
    }, [rereadCard]),
  );
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  // Said while a purchase is undecided (MESITA-5645): not an error, not bought.
  const [notice, setNotice] = useState<string | null>(null);
  // One request id per place, voucher, quantity, card and price (buy-attempt.ts): a
  // retry after an unknown outcome, or while the purchase is undecided,
  // carries the same one, so it never charges twice. It is not the screen's:
  // leaving and coming back sends the same id.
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

  const money = detail.data?.money;
  const specialRow = isSpecial ? special.rows.find((r) => r.voucher === voucher) : undefined;
  const line = isSpecial ? (held?.row ?? specialRow) : money?.catalog[voucher as VoucherKey];
  // What the guest pays and gets in all; `line` stays one unit, which the
  // server checks and multiplies.
  const total = line ? linesTotal(line, qty) : null;
  const currency = money?.currency ?? "mxn";
  // A Special voucher's own state: listed on sale and the one unit fits the
  // guest. The Standard flag (vouchers_on_sale) says nothing about it.
  const onSale = isSpecial ? !!specialRow && specialBuyable(specialRow) : !!money && money.sell.includes(voucher as VoucherKey) && money.vouchers_on_sale !== false;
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
    enabled: deviceWallet.data === true && onSale && !!line && !held,
  });
  const wallet = phoneWallet({ os: Platform.OS, appleMerchantId: env.appleMerchantId, deviceReady: deviceWallet.data === true, setup: setup.data });

  if (detail.isError && !detail.data) {
    return (
      <Screen center>
        <ErrorState title={t("pay.buy.loadFailed")} message={t("pay.checkConnection")} onRetry={() => void detail.refetch()} />
      </Screen>
    );
  }
  // The Special rows were not read: that is not "off sale".
  if (special.failed && !held) {
    return (
      <Screen center>
        <ErrorState title={t("pay.buy.loadFailed")} message={t("pay.checkConnection")} onRetry={special.reread} />
      </Screen>
    );
  }
  if (!detail.data || card.isPending || (special.pending && !held)) {
    return (
      <Screen>
        <Skeleton style={styles.bone} />
        <Skeleton style={styles.cardBone} />
      </Screen>
    );
  }

  // `earlier` (MESITA-5848): the tap was answered by an earlier purchase of
  // this voucher (one this app left undecided, or one the server resumed
  // after a restart) that went through meanwhile: not a fresh "Paid". Its
  // credit shows on the place's card, where the screen goes. The paid id is
  // noted for the Offers screen, which clears its pick on it (MESITA-5886).
  // MESITA-5906: `charged` names the card an earlier purchase charged.
  const done = (purchaseId: string, earlier: boolean, charged: ChargedCard | null = null) => {
    paidPurchases.note(placeId, purchaseId);
    void client.invalidateQueries({ queryKey: ["wallet"] });
    void client.invalidateQueries({ queryKey: ["place-detail", placeId] });
    if (!alive.current) return;
    if (earlier) Alert.alert(EARLIER_WENT_THROUGH.title, earlierWentThroughMessage(charged));
    router.replace({ pathname: "/wallet/place/[id]", params: { id: placeId } });
  };

  // A Special purchase is no longer undecided (paid, ended, or never opened):
  // its row is let go, and what is left is listed again (MESITA-7727).
  const letGo = (key: string) => {
    if (!isSpecial) return;
    heldSpecials.end(key);
    void client.invalidateQueries({ queryKey: ["place-money", placeId] });
  };
  // The attempt is over: its request id is freed.
  const endAttempt = (key: string) => {
    buyAttempts.end(key);
    letGo(key);
  };

  const waitFor = async (purchaseId: string, key: string, earlier: boolean, charged: ChargedCard | null = null) => {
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
    if (end === "left") return buyAttempts.hold(key);
    if (end === "bought") {
      endAttempt(key);
      return done(purchaseId, earlier, charged);
    }
    if (end === "failed") {
      endAttempt(key);
      setError(BUY_REFUSAL.failed);
      setPhase("idle");
      return;
    }
    // STILL UNDECIDED IS NOT BOUGHT (MESITA-5645): the bank has not answered,
    // or the purchase is under review and was never paid. The screen stays
    // and says so; the attempt keeps its request id, so Pay reads this same
    // purchase again and cannot start a second one.
    buyAttempts.hold(key);
    setNotice(i18n.t(STILL_CONFIRMING));
    setPhase("idle");
  };

  const pay = async () => {
    // The ref stops a second tap in the same frame, before the phase is drawn.
    if (held || !line || !card.data || phase !== "idle" || paying.current) return;
    paying.current = true;
    const key = buyAttemptKey({ placeId, voucher, qty, cardId: card.data.id, priceCents: line.price_cents });
    const attempt = buyAttempts.take(key, () => Crypto.randomUUID());
    const firstTry = attempt.tries === 1;
    const heldAtTap = attempt.held;
    // Kept from the tap: the server may open the purchase and its answer be lost.
    const keep: HeldSpecial | null = specialRow
      ? { guestId, placeId, row: specialRow, key, requestId: attempt.id, cardId: card.data.id, purchaseId: null, charged: null }
      : null;
    if (keep) heldSpecials.hold(keep);
    setError(null);
    setNotice(null);
    setPhase("paying");
    try {
      const { purchaseId, card: step, earlier: resumed, chargedCard } = await buyVoucher({
        placeId,
        requestId: attempt.id,
        cardId: card.data.id,
        voucher,
        qty,
        priceCents: line.price_cents,
        creditCents: line.credit_cents,
      });
      // A held attempt (an earlier try left it undecided) or the server's
      // resume of an open purchase is an earlier purchase, never this tap's.
      // A retry after a refusal is not held: its success is this tap's charge.
      const earlier = buyAnswerEarlier(resumed, heldAtTap);
      if (step.status === "succeeded") {
        endAttempt(key);
        return done(purchaseId, earlier, chargedCard);
      }
      if (keep) heldSpecials.hold({ ...keep, purchaseId, charged: chargedCard });
      if (step.status === "requires_action") await runBankCheck(step).catch(() => undefined);
      await waitFor(purchaseId, key, earlier, chargedCard);
    } catch (err) {
      const code = err instanceof EdgeError ? err.code : null;
      // MESITA-5848: only a closed purchase frees the request id; any other
      // refusal keeps it and says its line.
      const closed = buyAttemptClosed(code, firstTry);
      if (closed) endAttempt(key);
      // MESITA-7727: a Special buy whose answer was lost may be paid, so it
      // stays held and is not said to have failed. A refused one is let go
      // and lists again; nothing is sent again.
      else if (keep && buyUndecided(err)) {
        if (alive.current) setPhase("idle");
        return;
      } else letGo(key);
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
    if (held || !line || !wallet || !setup.data?.available || phase !== "idle" || paying.current) return;
    paying.current = true;
    const how = setup.data;
    // Its own attempt: a wallet purchase never shares a card's request id.
    const key = buyAttemptKey({ placeId, voucher, qty, cardId: `wallet:${wallet}`, priceCents: line.price_cents });
    const attempt = buyAttempts.take(key, () => Crypto.randomUUID());
    const firstTry = attempt.tries === 1;
    const heldAtTap = attempt.held;
    setError(null);
    setNotice(null);
    setPhase("paying");
    try {
      const end = await payWithWallet({
        open: () => buyVoucherExpress({ placeId, requestId: attempt.id, voucher, qty, priceCents: line.price_cents, creditCents: line.credit_cents }),
        sheet: (step) => showWalletSheet(step, { country: how.country, currency: how.currency, label: how.label, testEnv: testMode }),
        cancel: cancelPrepay,
      });
      if (end.end === "paid") {
        endAttempt(key);
        return done(end.purchaseId, buyAnswerEarlier(end.earlier, heldAtTap));
      }
      // Undecided, or the settle's answer was lost after the sheet confirmed
      // (MESITA-5929): the purchase's own status decides, never "failed".
      if (end.end === "waiting") {
        if (specialRow) heldSpecials.hold({ guestId, placeId, row: specialRow, key, requestId: attempt.id, cardId: null, purchaseId: end.purchaseId, charged: null });
        return await waitFor(end.purchaseId, key, buyAnswerEarlier(end.earlier, heldAtTap));
      }
      // The sheet closed, broke, or the wallet's card was declined:
      // payWithWallet already cancelled the server's PaymentIntent and
      // released its hold, so the card path is free at once.
      if (end.released) endAttempt(key);
      if (!alive.current) return;
      if (end.end === "declined") setError(BUY_REFUSAL.wallet_declined);
      if (end.end === "failed") setError(BUY_REFUSAL.failed);
      setPhase("idle");
    } catch (err) {
      const code = err instanceof EdgeError ? err.code : null;
      if (buyAttemptClosed(code, firstTry)) endAttempt(key);
      // MESITA-7727: a refused Special voucher lists again; nothing is sent
      // again. No sheet was confirmed, so nothing was paid.
      else letGo(key);
      if (code === "price_changed" || code === "place_cap" || code === "guest_cap") void detail.refetch();
      if (code === "disabled") void setup.refetch();
      if (!alive.current) return;
      setError(refusalLine(code, err));
      setPhase("idle");
    } finally {
      paying.current = false;
    }
  };

  // Pay while a Special purchase is undecided: that purchase is checked, by
  // its own request id; no new one can open (special-buy.ts checkHeldBuy).
  const checkHeld = async (one: HeldSpecial) => {
    if (phase !== "idle" || paying.current) return;
    paying.current = true;
    setError(null);
    setNotice(null);
    setPhase("paying");
    try {
      const end = await checkHeldBuy(one, {
        replay: (cardId) => replayVoucherBuy({ placeId, requestId: one.requestId, cardId, voucher }),
        bankCheck: runBankCheck,
      });
      // After a lost answer this is the purchase's first; a known one is earlier.
      const earlier = one.purchaseId !== null;
      if (end.end === "bought") {
        endAttempt(one.key);
        return done(end.purchaseId, earlier, end.charged);
      }
      if (end.end === "wait" && end.purchaseId !== null) {
        heldSpecials.hold({ ...one, purchaseId: end.purchaseId, charged: end.charged });
        return await waitFor(end.purchaseId, one.key, earlier, end.charged);
      }
      if (end.end !== "wait") {
        if (end.end === "closed") endAttempt(one.key);
        else letGo(one.key);
        // The check sends no price, so its price_changed is not the guest's news.
        if (alive.current) setError((end.code !== "price_changed" && BUY_REFUSAL[end.code]) || BUY_REFUSAL.failed);
      }
      if (alive.current) setPhase("idle");
    } finally {
      paying.current = false;
    }
  };

  const busy = phase !== "idle";
  const undecided = busy ? undefined : held;
  // The wallet's own button (Apple's and Google's rules: their mark, their
  // words), above the saved card.
  const walletButton =
    wallet && total && onSale && !undecided ? (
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
        card.data || held ? (
          <>
            {walletButton}
            <Button
              label={phase === "waiting" ? t("pay.label.confirming") : total ? t("pay.offer.payAmount", { amount: moneyLabel(total.price_cents, currency) }) : t("app.label.pay")}
              busy={busy}
              disabled={!held && (!line || !onSale)}
              onPress={() => void (held ? checkHeld(held) : pay())}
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
          // A Special voucher with no row left was taken off sale, not unpriced.
          isSpecial ? null : <Text role="body">{t("pay.buy.notPriced")}</Text>
        )}
        {/* Who sells and owes the credit, in the panel every way to pay shares
            (Pato, MESITA-7246). */}
        <Text role="small" tone="muted" testID="buy-owed-by">{creditsOwedBy(locale, detail.data.name)}</Text>
        {!onSale && !held && (line || isSpecial) ? <Text role="small" tone="danger">{t("pay.buy.notOnSale")}</Text> : null}
      </View>
      {/* An undecided purchase already has its card or wallet. */}
      {undecided ? null : (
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
      )}
      {notice || undecided ? (
        <Text role="small" accessibilityRole="alert">{notice ?? t(STILL_CONFIRMING)}</Text>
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
