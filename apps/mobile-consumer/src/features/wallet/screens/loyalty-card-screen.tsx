import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useRouter, type Href } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";

import { moneyLabel } from "@/generated/shared/lib/money";
import { ErrorState } from "@/components/error-state";
import { Icon, type IconName } from "@/components/icon";
import { Screen } from "@/components/screen";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { EdgeError } from "@/lib/edge";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import {
  availableIn,
  canRemoveCard,
  entryDate,
  entryLabel,
  entryPath,
  getWallet,
  giftAction,
  removeLoyaltyCard,
  WALLET_KEY,
  type LoyaltyCard,
} from "../api";

// A PLACE'S LOYALTY CARD (the web's /wallet/place/<id>, WalletPlaceScreen +
// PlaceCredit, MESITA-5428). Top to bottom, as the web: the dark box with the
// pink card and four round buttons (View Place · Buy Credits · Pay Bill ·
// Send Gift), the held-credit line, Pending Bonuses, this place's history,
// and Remove from Wallet for a pinned empty card. One read paints it: the
// Wallet. No card here: back to Pay.

/** One tick a minute for the pending countdowns. */
const TICK_MS = 30_000;

export function LoyaltyCardScreen({ placeId }: { placeId: string }) {
  const t = useT();
  const router = useRouter();
  const client = useQueryClient();
  const wallet = useQuery({ queryKey: WALLET_KEY, queryFn: ({ signal }) => getWallet(signal) });
  const card = wallet.data?.cards.find((c) => c.placeId === placeId) ?? null;
  const [now, setNow] = useState(() => Date.now());
  const counting = card?.entries.some((e) => e.pending) ?? false;
  useEffect(() => {
    if (!counting) return;
    const id = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(id);
  }, [counting]);

  useEffect(() => {
    if (wallet.data && !card) router.replace("/pay");
  }, [wallet.data, card, router]);

  if (wallet.isError && !wallet.data) {
    const err = wallet.error;
    return (
      <Screen center>
        <ErrorState
          title={t("pay.wallet.creditFailed")}
          message={t("pay.checkConnection")}
          offline={err instanceof EdgeError && err.kind === "network"}
          onRetry={() => void wallet.refetch()}
        />
      </Screen>
    );
  }
  if (!card || !wallet.data) {
    return (
      <Screen>
        <View style={styles.dark}>
          <Skeleton style={styles.cardBone} />
          <View style={styles.actions}>
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} style={styles.roundBone} />
            ))}
          </View>
        </View>
        <Skeleton style={styles.listBone} />
      </Screen>
    );
  }

  const remove = () =>
    Alert.alert(t("pay.card.removeTitle"), t("pay.card.removeBody"), [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () =>
          void removeLoyaltyCard(placeId)
            .then(() => {
              void client.invalidateQueries({ queryKey: WALLET_KEY });
              router.back();
            })
            .catch((err: unknown) => {
              const kept = err instanceof EdgeError && err.code === "has_credit";
              Alert.alert(t(kept ? "pay.wallet.hasCredit" : "pay.wallet.removeFailed"));
              if (kept) void wallet.refetch();
            }),
      },
    ]);

  return (
    <Screen>
      <Top card={card} canSend={wallet.data.canSend} go={(path) => router.push(path as Href)} />
      <Pending card={card} now={now} go={(path) => router.push(path as Href)} />
      <History card={card} go={(path) => router.push(path as Href)} />
      {canRemoveCard(card) ? (
        <Pressable accessibilityRole="button" onPress={remove} style={styles.remove}>
          <Text role="small" tone="muted">{t("pay.card.removeLink")}</Text>
        </Pressable>
      ) : null}
    </Screen>
  );
}

function Top({ card, canSend, go }: { card: LoyaltyCard; canSend: boolean; go: (path: string) => void }) {
  const t = useT();
  const muted = card.availableCents <= 0;
  const amount = moneyLabel(Math.max(0, card.availableCents), card.currency);
  const coming = card.pendingCents > 0 ? t("pay.card.pendingPlus", { amount: moneyLabel(card.pendingCents, card.currency) }) : null;
  const held = card.spendableCents < card.availableCents;
  const gift = giftAction(canSend, card);
  return (
    <View style={styles.dark}>
      <View
        accessibilityRole="image"
        accessibilityLabel={`${t("pay.card.label", { place: card.name, amount })}${coming ? `, ${coming}` : ""}`}
        style={styles.card}
      >
        <View style={styles.cardTop}>
          <View style={styles.cardPlace}>
            <Mark card={card} size={28} />
            <Text role="label" tone="onInk" numberOfLines={2} style={styles.flex}>{card.name}</Text>
          </View>
          <Text role="label" tone="onInkSoft">Mesita</Text>
        </View>
        <View>
          <Text role="cover" tone={muted ? "onInkSoft" : "onInk"}>{amount}</Text>
          {coming ? <Text role="label" tone="onInkSoft">{coming}</Text> : null}
          <Text role="tag" tone="onInkSoft" style={styles.eyebrow}>LOYALTY CARD</Text>
        </View>
      </View>
      {card.gone ? (
        <Text role="small" tone="onInkSoft">{t("pay.card.gone")}</Text>
      ) : (
        <View style={styles.actions}>
          <Round icon="store" label="View Place" onPress={() => go(`/place/${card.placeId}`)} />
          {card.sells ? <Round icon="percent" label="Buy Credits" onPress={() => go(`/place/${card.placeId}/offers`)} /> : null}
          <Round icon="qr" label="Pay Bill" onPress={() => go(`/pay/code?placeId=${encodeURIComponent(card.placeId)}`)} />
          {gift === "open" ? (
            <Round icon="gift" label="Send Gift" onPress={() => go(`/wallet/place/${card.placeId}/send`)} />
          ) : gift ? (
            <Round icon="gift" label="Send Gift" dim onPress={() => Alert.alert(t(gift.blocked))} />
          ) : null}
        </View>
      )}
      {held ? (
        <Text role="small" tone="onInkSoft">
          Some credit is held by an open payment. It returns when that payment finishes or expires.
        </Text>
      ) : null}
    </View>
  );
}

function Pending({ card, now, go }: { card: LoyaltyCard; now: number; go: (path: string) => void }) {
  const pending = card.entries.filter((e) => e.pending);
  if (pending.length === 0) return null;
  return (
    <View style={styles.panel}>
      <Text role="strong">Pending Bonuses</Text>
      {pending.map((e, i) => {
        const words = `${moneyLabel(e.amount_cents, card.currency)} ${entryLabel(e).toLowerCase()} · ${availableIn(e.available_at, now)}`;
        const to = entryPath(card.placeId, e);
        return (
          <Pressable key={`${e.kind}-${e.at}-${i}`} accessibilityRole={to ? "link" : undefined} disabled={!to} onPress={() => to && go(to)} style={styles.pendingBox}>
            <Icon name="clock-3" size={16} color={colors.statusBlueInk} />
            <Text role="label" style={[styles.flex, { color: colors.statusBlueInk }]}>{words}</Text>
            {to ? <Icon name="chevron-right" size={16} color={colors.statusBlueInk} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

function History({ card, go }: { card: LoyaltyCard; go: (path: string) => void }) {
  const t = useT();
  const settled = card.entries.filter((e) => !e.pending);
  return (
    <View style={styles.panel}>
      <Text role="strong">Tickets</Text>
      {settled.length === 0 ? (
        <Text role="small" tone="muted">{t("pay.card.nothingYet")}</Text>
      ) : (
        settled.map((e, i) => {
          const to = entryPath(card.placeId, e);
          const sign = e.amount_cents < 0 ? "−" : "+";
          return (
            <Pressable
              key={`${e.kind}-${e.at}-${i}`}
              accessibilityRole={to ? "link" : undefined}
              disabled={!to}
              onPress={() => to && go(to)}
              style={({ pressed }) => [styles.row, pressed && pressedStyle]}
            >
              <View style={styles.flex}>
                <Text role="label">{entryLabel(e)}</Text>
                <Text role="caption" tone="muted">{entryDate(e.at)}</Text>
              </View>
              <Text role="numeric">{`${sign}${moneyLabel(Math.abs(e.amount_cents), card.currency)}`}</Text>
              {to ? <Icon name="chevron-right" size={16} color={colors.muted} /> : null}
            </Pressable>
          );
        })
      )}
    </View>
  );
}

function Round({ icon, label, onPress, dim = false }: { icon: IconName; label: string; onPress: () => void; dim?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.round, dim && styles.dim, pressed && pressedStyle]}>
      <View style={styles.roundFace}>
        <Icon name={icon} size={20} strokeWidth={2.25} />
      </View>
      <Text role="caption" tone="onInk" style={styles.roundLabel}>{label}</Text>
    </Pressable>
  );
}

export function Mark({ card, size = 32 }: { card: Pick<LoyaltyCard, "photo" | "name">; size?: number }) {
  const box = { width: size, height: size, borderRadius: size / 2 };
  if (card.photo) return <Image source={{ uri: card.photo }} style={[styles.mark, box]} contentFit="cover" />;
  return (
    <View style={[styles.mark, box]}>
      <Text role="label">{card.name.trim().charAt(0).toUpperCase() || "?"}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  dark: { backgroundColor: colors.ink, borderRadius: radius.panel, padding: 20, gap: space.lg },
  card: {
    alignSelf: "center",
    width: "80%",
    aspectRatio: 1.586,
    borderRadius: radius["2xl"],
    backgroundColor: colors.brand,
    padding: space.lg,
    justifyContent: "space-between",
  },
  cardTop: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: space.sm },
  cardPlace: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.sm },
  eyebrow: { marginTop: space.xs, letterSpacing: 1 },
  actions: { flexDirection: "row", justifyContent: "space-around", gap: space.xs },
  round: { width: 72, alignItems: "center", gap: 6 },
  roundFace: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center" },
  roundLabel: { textAlign: "center" },
  dim: { opacity: 0.5 },
  mark: { backgroundColor: colors.fill, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  panel: { backgroundColor: colors.paper, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, padding: space.lg, gap: space.sm },
  pendingBox: { flexDirection: "row", alignItems: "center", gap: space.sm, backgroundColor: colors.statusBlue, borderRadius: radius.xl, padding: space.md },
  row: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 48, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  remove: { alignSelf: "center", minHeight: 44, justifyContent: "center", paddingHorizontal: space.md },
  cardBone: { alignSelf: "center", width: "80%", aspectRatio: 1.586, borderRadius: radius["2xl"] },
  roundBone: { width: 52, height: 52, borderRadius: 26 },
  listBone: { height: 200, borderRadius: radius.panel },
});
