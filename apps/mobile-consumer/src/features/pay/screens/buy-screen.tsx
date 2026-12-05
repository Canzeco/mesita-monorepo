import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { moneyLabel } from "@/generated/shared/lib/money";
import { prepaySplitWords } from "@/generated/shared/lib/offers";
import type { VoucherKey } from "@/generated/shared/place-detail";
import { Button } from "@/components/button";
import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Screen } from "@/components/screen";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { getPlaceDetail } from "@/features/place";
import { EdgeError } from "@/lib/edge";
import { colors, radius, space } from "@/theme";

import { BUY_REFUSAL, buyVoucher, isDefinitiveBuyRefusal, payCard, readPrepayStatus } from "../api";
import { runBankCheck } from "../bank-check";
import { buyAttemptKey, buyAttempts, buyStatusEnd, STILL_CONFIRMING } from "../buy-attempt";

// BUY CREDITS WITH A SAVED CARD (MESITA-5430; the web's Offers checkout,
// MESITA-4065: "the Offers page is the checkout ... a guest with no card adds
// one in the app first"). One voucher, the guest's card, Pay; the bank's
// check when it asks; then the purchase's status until it is paid, and the
// place's Loyalty Card. Every amount is the server's catalog line, sent back
// as `expected_cents` so a moved price is refused before any charge. Only a
// paid purchase leaves for the Loyalty Card (MESITA-5645): one still
// undecided keeps the screen, and its request id.

/** How long a processing purchase is read before the screen stops waiting. */
const POLL_MS = 2_000;
const POLL_FOR_MS = 60_000;

type Phase = "idle" | "paying" | "waiting";

export function BuyScreen({ placeId, voucher, name }: { placeId: string; voucher: string; name: string }) {
  const router = useRouter();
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
  // One request id per place, voucher, card and price (buy-attempt.ts): a
  // retry after an unknown outcome, or while the purchase is undecided,
  // carries the same one, so it never charges twice. It is not the screen's:
  // leaving and coming back sends the same id.
  const paying = useRef(false);

  const money = detail.data?.money;
  const line = money?.catalog[voucher as VoucherKey];
  const currency = money?.currency ?? "mxn";
  const onSale = !!money && money.sell.includes(voucher as VoucherKey) && money.vouchers_on_sale !== false;

  if (detail.isError && !detail.data) {
    return (
      <Screen center>
        <ErrorState title="Couldn't load this offer" message="Check your connection and try again." onRetry={() => void detail.refetch()} />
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

  const done = () => {
    void client.invalidateQueries({ queryKey: ["wallet"] });
    void client.invalidateQueries({ queryKey: ["pay-credits"] });
    void client.invalidateQueries({ queryKey: ["place-detail", placeId] });
    router.replace({ pathname: "/wallet/place/[id]", params: { id: placeId } });
  };

  const waitFor = async (purchaseId: string, key: string) => {
    setPhase("waiting");
    const until = Date.now() + POLL_FOR_MS;
    while (Date.now() < until) {
      const status = await readPrepayStatus(purchaseId).catch(() => "processing" as const);
      const end = buyStatusEnd(status);
      if (end === "bought") {
        buyAttempts.end(key);
        return done();
      }
      if (end === "failed") {
        buyAttempts.end(key);
        setError(BUY_REFUSAL.failed);
        setPhase("idle");
        return;
      }
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
    // STILL UNDECIDED IS NOT BOUGHT (MESITA-5645): the bank has not answered,
    // or the purchase is under review and was never paid. The screen stays
    // and says so; the attempt keeps its request id, so Pay reads this same
    // purchase again and cannot start a second one.
    setNotice(STILL_CONFIRMING);
    setPhase("idle");
  };

  const pay = async () => {
    // The ref stops a second tap in the same frame, before the phase is drawn.
    if (!line || !card.data || phase !== "idle" || paying.current) return;
    paying.current = true;
    const key = buyAttemptKey({ placeId, voucher, cardId: card.data.id, priceCents: line.price_cents });
    const attempt = buyAttempts.take(key, () => Crypto.randomUUID());
    const firstTry = attempt.tries === 1;
    setError(null);
    setNotice(null);
    setPhase("paying");
    try {
      const { purchaseId, card: step } = await buyVoucher({
        placeId,
        requestId: attempt.id,
        cardId: card.data.id,
        voucher,
        priceCents: line.price_cents,
        creditCents: line.credit_cents,
      });
      if (step.status === "succeeded") {
        buyAttempts.end(key);
        return done();
      }
      if (step.status === "requires_action") await runBankCheck(step).catch(() => undefined);
      await waitFor(purchaseId, key);
    } catch (err) {
      const code = err instanceof EdgeError ? err.code : null;
      const status = err instanceof EdgeError ? err.status : null;
      if (isDefinitiveBuyRefusal(status, code, firstTry)) buyAttempts.end(key);
      if (code === "price_changed") void detail.refetch();
      if (code === "card_not_found") void card.refetch();
      setError((code && BUY_REFUSAL[code]) || BUY_REFUSAL.failed);
      setPhase("idle");
    } finally {
      paying.current = false;
    }
  };

  const busy = phase !== "idle";
  return (
    <Screen
      footer={
        card.data ? (
          <>
            <Button
              label={phase === "waiting" ? "Confirming…" : line ? `Pay ${moneyLabel(line.price_cents, currency)}` : "Pay"}
              busy={busy}
              disabled={!line || !onSale}
              onPress={() => void pay()}
            />
            <Text role="caption" tone="muted" style={styles.center}>Credits are spent in person at this place.</Text>
          </>
        ) : (
          <Button label="Add a card" onPress={() => router.push("/me/add-card")} />
        )
      }
    >
      {money?.test_mode ? <Text role="small">Test mode. No real money is moving, and the offers are fake.</Text> : null}
      <View style={styles.panel}>
        <Text role="small" tone="muted">{detail.data.name}</Text>
        <Text role="title">{name || "Credits"}</Text>
        {line ? (
          <>
            <Text role="body">{`${prepaySplitWords(line, currency)}.`}</Text>
            <View style={styles.rows}>
              <Row label="You pay" value={moneyLabel(line.price_cents, currency)} />
              <Row label="You get" value={moneyLabel(line.credit_cents, currency)} />
            </View>
          </>
        ) : (
          <Text role="body">{"This offer isn't priced yet."}</Text>
        )}
        {!onSale && line ? <Text role="small" tone="danger">{"This offer isn't on sale right now."}</Text> : null}
      </View>
      <View style={styles.panel}>
        <Text role="strong">Pay with</Text>
        {card.data ? (
          <View style={styles.cardRow}>
            <Icon name="card" size={20} />
            <Text role="label" style={styles.flex}>{`${card.data.brand.toUpperCase()} •••• ${card.data.last4}`}</Text>
            <Pressable accessibilityRole="button" onPress={() => router.push("/me/card")} style={styles.change}>
              <Text role="label">Change</Text>
            </Pressable>
          </View>
        ) : (
          <Text role="small" tone="muted">Add a card to buy credit. It stays saved for next time.</Text>
        )}
      </View>
      {notice ? (
        <Text role="small" accessibilityRole="alert">{notice}</Text>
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
  bone: { height: 160, borderRadius: radius.panel },
  cardBone: { height: 88, borderRadius: radius.panel },
});
