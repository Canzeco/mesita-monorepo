import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { creditsHelp } from "@/generated/shared/lib/credits-help";
import { moneyLabel } from "@/generated/shared/lib/money";
import { ErrorState } from "@/components/error-state";
import { Icon, type IconName } from "@/components/icon";
import { TaskHeader } from "@/components/task-header";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { EdgeError } from "@/lib/edge";
import { usePlaceT } from "@/lib/i18n/place-catalog";
import { useLocale, useT } from "@/lib/i18n/useT";
import { colors, disabledOpacity, pressedStyle, radius, space } from "@/theme";

import { canRemoveCard, onlyLocked, refundPath, removeLoyaltyCard, SETTLING_READ_MS, toWallet, WALLET_KEY, walletQuery, type LoyaltyCard } from "../api";
import { Mark } from "../components/mark";
import { Tickets } from "../components/place-tickets-panel";
import { landsIn, nextLanding } from "../entries";
import { giftAction } from "../gifts";
import type { PlaceTicketRow } from "../place-tickets";
import { stampsNotReady, stampsQuery, type Stamps } from "../stamps";

// THE GUEST'S LOYALTY CARD AT ONE PLACE (MESITA-5428; the canvas Pato
// approved, MESITA-6779; credits and rewards on one card, MESITA-7772). Top
// to bottom: a round Back and the place's name; the black box with the pink
// card (the amount, CREDITS, the next bonus and its clock), the guest's
// stamps there under it (the count and the reward, never a QR; nothing where
// the guest holds no Rewards card) and up to four round buttons (Buy Credits
// · Pay Bill · Send Gift · View Place); this place's tickets (Vouchers · Bids · Visits · Gifts); Remove
// from Wallet for a pinned empty card; How it works. Buy Credits is the one
// door to buying here (Pato, 2026-12-23, MESITA-7775): the place's Offers
// page, where Bid is the third choice after Small and Big, so it shows where
// the place sells a voucher or takes a bid. The Wallet paints it; the bids
// come from the route, since features/pay reads them. No card here: back to
// Pay.

/** The bonus clock's tick. */
const TICK_MS = 1_000;

/** This place's bids (features/pay), null while the `bids` flag is off or
 *  they are not read yet. `takesBids`: the place can take one now. */
type PlaceBids = { rows: PlaceTicketRow[]; takesBids: boolean } | null;

export function LoyaltyCardScreen({ placeId, bids }: { placeId: string; bids: PlaceBids }) {
  const t = useT();
  const router = useRouter();
  const client = useQueryClient();
  const insets = useSafeAreaInsets();
  const back = () => (router.canGoBack() ? router.back() : router.replace("/pay"));
  const frame = [styles.content, { paddingTop: space.md, paddingBottom: insets.bottom + space.sm }];
  // A purchase still confirming: said on
  // the page and read again until the server settles it.
  const wallet = useQuery({
    ...walletQuery(toWallet),
    refetchInterval: (query) => (query.state.data?.settling === true ? SETTLING_READ_MS : false),
  });
  const card = wallet.data?.cards.find((c) => c.placeId === placeId) ?? null;
  // Its own read: the credits never wait for the stamps, nor fail with them.
  const stamps = useQuery(stampsQuery(placeId));
  const settling = wallet.data?.settling === true;
  const [now, setNow] = useState(() => Date.now());
  const counting = card ? nextLanding(card.entries, now) !== null : false;
  useEffect(() => {
    if (!counting) return;
    const id = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(id);
  }, [counting]);

  // No card here: Pay. Not while a purchase here is still confirming: a
  // first one brings the card with it (MESITA-3617).
  useEffect(() => {
    if (wallet.data && !card && !settling) router.replace("/pay");
  }, [wallet.data, card, settling, router]);

  if (wallet.isError && !wallet.data) {
    const err = wallet.error;
    return (
      <View style={styles.page}>
        <TaskHeader title={t("app.label.credits")} back={back} />
        <ErrorState
          title={t("pay.wallet.creditFailed")}
          message={t("pay.checkConnection")}
          offline={err instanceof EdgeError && err.kind === "network"}
          onRetry={() => void wallet.refetch()}
        />
      </View>
    );
  }
  if (!card || !wallet.data) {
    return (
      <View style={styles.page}>
        <TaskHeader title={card?.name ?? t("app.label.credits")} back={back} />
        <ScrollView style={styles.page} contentContainerStyle={frame}>
          {settling ? <Text role="small" tone="muted" accessibilityLiveRegion="polite">{t("pay.card.confirming")}</Text> : null}
          <View style={styles.dark}>
            <Skeleton style={styles.cardBone} />
            <View style={styles.actions}>
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} style={styles.roundBone} />
              ))}
            </View>
          </View>
          <Skeleton style={styles.listBone} />
        </ScrollView>
      </View>
    );
  }

  const remove = () =>
    Alert.alert(t("pay.card.removeTitle", { place: card.name }), t("pay.card.removeBody"), [
      { text: t("app.label.cancel"), style: "cancel" },
      {
        text: t("app.label.remove"),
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
    <View style={styles.page}>
      <TaskHeader title={card.name} back={back} />
      <ScrollView style={styles.page} contentContainerStyle={frame}>
        <Top card={card} now={now} canSend={wallet.data.canSend} takesBids={bids?.takesBids === true} stamps={<StampsArea read={stamps} />} go={(path) => router.push(path as Href)} />
        {settling ? <Text role="small" tone="muted" accessibilityLiveRegion="polite">{t("pay.card.confirming")}</Text> : null}
        <Tickets card={card} bids={bids?.rows ?? null} gifts={wallet.data.gifts.filter((g) => g.place_id === placeId)} now={now} go={(path) => router.push(path as Href)} />
        {canRemoveCard(card) ? (
          <Pressable accessibilityRole="button" onPress={remove} style={styles.remove}>
            <Text role="small" tone="muted">{t("pay.card.removeLink")}</Text>
          </Pressable>
        ) : null}
        <HowItWorks />
      </ScrollView>
    </View>
  );
}

/** HOW IT WORKS AT THE BOTTOM (MESITA-5302, the web's CreditsHowItWorks):
 *  in person only first, then the rules, one source (credits-help) in the
 *  guest's language. Closed until tapped. */
function HowItWorks() {
  const pt = usePlaceT();
  const help = creditsHelp(useLocale());
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.panel}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((o) => !o)} style={styles.howHead}>
        <Icon name="info" size={18} />
        <Text role="strong" style={styles.flex}>{pt("creditsHowTitle")}</Text>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={18} color={colors.muted} />
      </Pressable>
      {open ? (
        <>
          <Text role="small" tone="muted">{pt("creditsHowLead")}</Text>
          <View style={styles.inPerson}>
            <Text role="label">{help.inPerson.title}</Text>
            <Text role="small">{help.inPerson.text}</Text>
          </View>
          {help.rules.map((rule, i) => (
            <View key={rule.title} style={styles.rule}>
              <View style={styles.ruleNumber}>
                <Text role="caption" tone="onInk">{i + 1}</Text>
              </View>
              <View style={styles.flex}>
                <Text role="label">{rule.title}</Text>
                <Text role="small" tone="muted">{rule.text}</Text>
              </View>
            </View>
          ))}
        </>
      ) : null}
    </View>
  );
}

/** THE STAMPS UNDER THE CREDITS (MESITA-7772). Nothing where there is no card
 *  of the guest's to show; a bone while they load; one line when they fail,
 *  which asks again on a tap unless Mesita's key is the reason. */
function StampsArea({ read }: { read: { data: Stamps | null | undefined; isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown } }) {
  const t = useT();
  if (read.data === undefined) {
    if (read.isPending) return <Skeleton style={styles.stampsBone} />;
    if (!read.isError) return null;
    if (stampsNotReady(read.error)) return <Text role="small" tone="onInkSoft">{t("pay.stamps.notReady")}</Text>;
    return (
      <Pressable accessibilityRole="button" onPress={() => void read.refetch()} style={({ pressed }) => [styles.stampsRetry, pressed && pressedStyle]}>
        <Text role="small" tone="onInkSoft">{t("pay.stamps.failed")}</Text>
      </Pressable>
    );
  }
  const stamps = read.data;
  if (!stamps) return null;
  const count = t("pay.stamps.count", { filled: stamps.filled, total: stamps.total });
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={[`${t("pay.stamps.title")}, ${count}`, stamps.full ? t("pay.stamps.full") : null, stamps.reward].filter(Boolean).join(", ")} style={styles.stamps}>
      <View style={styles.stampsHead}>
        <Text role="button" tone="creditCardSoft" style={styles.creditsWord}>{t("pay.stamps.title")}</Text>
        <Text role="button" tone="onInk" style={styles.digits}>{stamps.full ? t("pay.stamps.full") : count}</Text>
      </View>
      <View style={styles.stampsRow}>
        {Array.from({ length: stamps.total }, (_, i) => (
          <View key={i} style={[styles.stamp, i < stamps.filled && styles.stampOn]} />
        ))}
      </View>
      {stamps.reward ? <Text role="small" tone="onInk">{stamps.reward}</Text> : null}
      {stamps.paused ? <Text role="small" tone="onInkSoft">{t("pay.stamps.paused")}</Text> : null}
    </View>
  );
}

function Top({ card, now, canSend, takesBids, stamps, go }: { card: LoyaltyCard; now: number; canSend: boolean; takesBids: boolean; stamps: ReactNode; go: (path: string) => void }) {
  const t = useT();
  // MESITA-7124: the place's Commerce account ended and its credit locked.
  const locked = onlyLocked(card);
  const amount = moneyLabel(locked ? card.lockedCents : Math.max(0, card.availableCents), card.currency);
  const next = locked ? null : nextLanding(card.entries, now);
  const coming = next
    ? t("pay.landing", { amount: `+${moneyLabel(next.cents, card.currency)}`, time: landsIn(next.at, now) })
    : card.pendingCents > 0
      ? t("pay.card.pendingPlus", { amount: moneyLabel(card.pendingCents, card.currency) })
      : null;
  const held = card.spendableCents < card.availableCents;
  const gift = giftAction(canSend, card);
  return (
    <View style={styles.dark}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${t(locked ? "pay.card.lockedLabel" : "pay.card.label", { place: card.name, amount })}${coming ? `, ${coming}` : ""}`}
        style={styles.card}
      >
        <View style={styles.cardTop}>
          <View style={styles.cardPlace}>
            <Mark card={card} square />
            <Text role="strong" tone="onInk" numberOfLines={2} style={styles.flex}>{card.name}</Text>
          </View>
          <Text role="label" tone="creditCardSoft">Mesita</Text>
        </View>
        <View>
          <Text role="cardAmount" tone="onInk" numberOfLines={1} adjustsFontSizeToFit>{amount}</Text>
          <View style={styles.cardFoot}>
            <Text role="button" tone="creditCardSoft" style={styles.creditsWord}>{t("pay.label.credits2")}</Text>
            {coming ? (
              <View style={styles.coming}>
                <Icon name="clock" size={13} strokeWidth={2.25} color={colors.onInk} />
                <Text role="button" tone="onInk" numberOfLines={1} style={styles.digits}>{coming}</Text>
              </View>
            ) : locked ? (
              <View style={styles.coming}>
                <Icon name="lock" size={13} strokeWidth={2.25} color={colors.onInk} />
                <Text role="button" tone="onInk" numberOfLines={1}>{t("pay.card.locked")}</Text>
              </View>
            ) : null}
          </View>
        </View>
      </View>
      {stamps}
      {card.gone ? (
        <Text role="small" tone="onInkSoft">{t("pay.card.gone")}</Text>
      ) : (
        <View style={styles.actions}>
          {card.sells || takesBids ? <Round icon="percent" label={t("app.label.buyCredits")} onPress={() => go(`/place/${card.placeId}/offers`)} /> : null}
          {locked ? null : <Round icon="qr" label={t("pay.label.payBill")} onPress={() => go(`/pay/code?placeId=${encodeURIComponent(card.placeId)}`)} />}
          {gift === "open" ? (
            <Round icon="gift" label={t("pay.label.sendGift")} onPress={() => go(`/wallet/place/${card.placeId}/send`)} />
          ) : gift ? (
            <Round icon="gift" label={t("pay.label.sendGift")} dim onPress={() => Alert.alert(t(gift.blocked))} />
          ) : null}
          <Round icon="store" label={t("pay.label.viewPlace")} onPress={() => go(`/place/${card.placeId}`)} />
        </View>
      )}
      {card.lockedCents > 0 ? (
        <>
          {locked ? null : <Text role="label" tone="onInk" style={styles.digits}>{t("pay.row.locked", { amount: moneyLabel(card.lockedCents, card.currency) })}</Text>}
          <Text role="small" tone="onInkSoft">{t(card.notRecovered ? "pay.card.notRecoveredLine" : "pay.card.lockedLine")}</Text>
          {card.refundIds.length > 0 ? (
            <Pressable accessibilityRole="link" onPress={() => go(refundPath(card.refundIds))} style={({ pressed }) => [styles.refund, pressed && pressedStyle]}>
              <Text role="label" tone="onInk">{t("pay.card.seeRefund")}</Text>
              <Icon name="chevron-right" size={16} color={colors.onInk} />
            </Pressable>
          ) : null}
        </>
      ) : null}
      {held ? (
        <Text role="small" tone="onInkSoft">
          {t("pay.card.held")}
        </Text>
      ) : null}
    </View>
  );
}

function Round({ icon, label, onPress, dim = false }: { icon: IconName; label: string; onPress: () => void; dim?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.round, dim && styles.dim, pressed && pressedStyle]}>
      <View style={styles.roundFace}>
        {icon === "percent" ? <Text role="payTitle">%</Text> : <Icon name={icon} size={22} strokeWidth={2.25} />}
      </View>
      {/* Two words, two lines, on every phone. */}
      <Text role="caption" tone="onInk" style={styles.roundLabel}>{label.replace(" ", "\n")}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  refund: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  flex: { flex: 1 },
  digits: { fontVariant: ["tabular-nums"] },
  page: { flex: 1, backgroundColor: colors.page },
  content: { flexGrow: 1, paddingHorizontal: space.sm, gap: space.sm },
  dark: { backgroundColor: colors.meHero, borderRadius: radius.panel, padding: space.card, gap: space.card },
  // A bank card's shape, flat pink, as wide as the box: the Gift Card's corner and inset (gift-card-face.tsx).
  card: { width: "100%", aspectRatio: 1.586, borderRadius: radius.panel, padding: space.lg, justifyContent: "space-between", backgroundColor: colors.creditCard },
  cardTop: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: space.sm },
  cardPlace: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.sm },
  cardFoot: { marginTop: space.xs, minHeight: 26, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  creditsWord: { letterSpacing: 1.5 },
  coming: { flexShrink: 1, minHeight: 26, flexDirection: "row", alignItems: "center", gap: space.xs, paddingHorizontal: space.sm, borderRadius: radius.full, backgroundColor: colors.onInkWash },
  // The stamps: a row of rounds that wraps, the filled ones in the card's pink.
  stamps: { gap: space.sm },
  stampsHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  stampsRow: { flexDirection: "row", flexWrap: "wrap", gap: space.xs },
  stamp: { width: 20, height: 20, borderRadius: radius.full, backgroundColor: colors.onInkWash },
  stampOn: { backgroundColor: colors.creditCard },
  stampsBone: { height: 64, borderRadius: radius.xl },
  stampsRetry: { minHeight: 44, justifyContent: "center" },
  actions: { flexDirection: "row", gap: 2 },
  round: { flex: 1, alignItems: "center", gap: space.sm },
  roundFace: { width: 52, height: 52, borderRadius: radius.full, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center" },
  roundLabel: { textAlign: "center" },
  dim: { opacity: disabledOpacity },
  // The system's SectionCard on the grey page: 22 corner, 20 in, no border.
  panel: { backgroundColor: colors.paper, borderRadius: radius.panel, padding: space.card, gap: space.sm },
  remove: { alignSelf: "center", minHeight: 44, justifyContent: "center", paddingHorizontal: space.md },
  howHead: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 44 },
  inPerson: { gap: space.xs, padding: space.md, backgroundColor: colors.fill, borderRadius: radius.xl },
  rule: { flexDirection: "row", gap: space.sm },
  ruleNumber: { width: 24, height: 24, borderRadius: radius.full, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  cardBone: { width: "100%", aspectRatio: 1.586, borderRadius: radius.panel },
  roundBone: { width: 52, height: 52, borderRadius: radius.full },
  listBone: { height: 200, borderRadius: radius.panel },
});
