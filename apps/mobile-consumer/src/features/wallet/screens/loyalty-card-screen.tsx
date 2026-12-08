import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useRouter, type Href } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";

import { creditsHelp } from "@/generated/shared/lib/credits-help";
import { moneyLabel } from "@/generated/shared/lib/money";
import { ErrorState } from "@/components/error-state";
import { Icon, type IconName } from "@/components/icon";
import { Screen } from "@/components/screen";
import { Skeleton } from "@/components/skeleton";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { EdgeError } from "@/lib/edge";
import { usePlaceT } from "@/lib/i18n/place-catalog";
import { useLocale, useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import {
  availableIn,
  canRemoveCard,
  entryLabel,
  entryPath,
  listVisits,
  toWallet,
  walletQuery,
  giftAction,
  removeLoyaltyCard,
  SETTLING_READ_MS,
  WALLET_KEY,
  type LoyaltyCard,
  type WalletGift,
} from "../api";
import { giftRows, visitRows, voucherRows, type PlaceTicketRow, type PlaceTicketTab } from "../place-tickets";

// A PLACE'S LOYALTY CARD (the web's /wallet/place/<id>, WalletPlaceScreen +
// PlaceCredit, MESITA-5428). Top to bottom, as the web: the dark box with the
// pink card and four round buttons (View Place · Buy Credits · Pay Bill ·
// Send Gift), the held-credit line, Pending Bonuses, this place's tickets
// (Vouchers · Visits · Gifts, MESITA-6292, the web's scoped TicketsBoard),
// and Remove from Wallet for a pinned empty card. One read paints it: the
// Wallet. No card here: back to Pay.

/** One tick every 30 seconds for the pending countdowns. */
const TICK_MS = 30_000;

export function LoyaltyCardScreen({ placeId }: { placeId: string }) {
  const t = useT();
  const router = useRouter();
  const client = useQueryClient();
  // A purchase still confirming (the web's useWallet `confirming`): said on
  // the page and read again until the server settles it.
  const wallet = useQuery({
    ...walletQuery(toWallet),
    refetchInterval: (query) => (query.state.data?.settling === true ? SETTLING_READ_MS : false),
  });
  const card = wallet.data?.cards.find((c) => c.placeId === placeId) ?? null;
  const settling = wallet.data?.settling === true;
  const [now, setNow] = useState(() => Date.now());
  const counting = card?.entries.some((e) => e.pending) ?? false;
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
      {settling ? <Text role="small" tone="muted" accessibilityLiveRegion="polite">{t("pay.card.confirming")}</Text> : null}
      <Pending card={card} now={now} go={(path) => router.push(path as Href)} />
      <Tickets card={card} gifts={wallet.data.gifts.filter((g) => g.place_id === placeId)} now={now} go={(path) => router.push(path as Href)} />
      {canRemoveCard(card) ? (
        <Pressable accessibilityRole="button" onPress={remove} style={styles.remove}>
          <Text role="small" tone="muted">{t("pay.card.removeLink")}</Text>
        </Pressable>
      ) : null}
      <HowItWorks />
    </Screen>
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
        {/* The web's bank-card gradient + diagonal sheen (PlaceCredit.tsx,
         *  MESITA-4353): pink-500 to pink-800, a soft light band across it. */}
        <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
          <Defs>
            <LinearGradient id="loyaltyCardFill" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={colors.cardGradientStart} />
              <Stop offset="1" stopColor={colors.cardGradientEnd} />
            </LinearGradient>
            <LinearGradient id="loyaltyCardSheen" x1="0" y1="0" x2="1" y2="0.47">
              <Stop offset="0.35" stopColor={colors.onInk} stopOpacity={0} />
              <Stop offset="0.5" stopColor={colors.onInk} stopOpacity={0.14} />
              <Stop offset="0.65" stopColor={colors.onInk} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#loyaltyCardFill)" />
          <Rect width="100%" height="100%" fill="url(#loyaltyCardSheen)" />
        </Svg>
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
          {t("pay.card.held")}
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
        const words = `${moneyLabel(e.amount_cents, card.currency)} ${entryLabel(e).toLocaleLowerCase()} · ${availableIn(e.available_at, now)}`;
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

const TABS: { kind: PlaceTicketTab; label: string }[] = [
  { kind: "vouchers", label: "Vouchers" },
  { kind: "visits", label: "Visits" },
  { kind: "gifts", label: "Gifts" },
];

/** THIS PLACE'S TICKETS (MESITA-6292, the web's TicketsBoard with a place,
 *  MESITA-4279): Me › Tickets' three lists filtered to this place, Visits
 *  first. Visits reads consumer-visits-list (newest 50, Load more for the
 *  next 50, MESITA-4595) and keeps this place's; the rest is the wallet. */
function Tickets({ card, gifts, now, go }: { card: LoyaltyCard; gifts: WalletGift[]; now: number; go: (path: string) => void }) {
  const t = useT();
  const [kind, setKind] = useState<PlaceTicketTab>("visits");
  const visits = useInfiniteQuery({
    queryKey: ["visits-list"],
    queryFn: ({ pageParam, signal }) => listVisits(pageParam, signal),
    initialPageParam: null as string | null,
    // The next page: the visits before the oldest one held.
    getNextPageParam: (last) => {
      if (!last.truncated || last.visits.length === 0) return undefined;
      return last.visits.reduce((min, v) => (v.created_at < min ? v.created_at : min), last.visits[0].created_at);
    },
  });
  const all = visits.data?.pages.flatMap((p) => p.visits) ?? [];
  const more = visits.hasNextPage;
  // While older visits are unread, no payment older than the oldest held shows.
  const cutoff = more && all.length > 0 ? Math.min(...all.map((v) => Date.parse(v.created_at))) : null;
  const mine = all.filter((v) => v.place?.id === card.placeId);

  let rows: PlaceTicketRow[] | null;
  if (kind === "vouchers") rows = voucherRows(card, now);
  else if (kind === "gifts") rows = giftRows(gifts);
  else rows = visits.data ? visitRows(card, mine, cutoff) : null;

  return (
    <View style={styles.panel}>
      <View style={styles.tabs} accessibilityRole="tablist">
        {TABS.map((tab) => (
          <Pressable
            key={tab.kind}
            accessibilityRole="tab"
            accessibilityState={{ selected: kind === tab.kind }}
            onPress={() => setKind(tab.kind)}
            style={[styles.tab, kind === tab.kind && styles.tabOn]}
          >
            <Text role="label" tone={kind === tab.kind ? "onInk" : "ink"}>{tab.label}</Text>
          </Pressable>
        ))}
      </View>
      {kind === "visits" && visits.isError && !visits.data ? (
        <View style={styles.failed}>
          <Text role="small" tone="muted">{t("pay.checkConnection")}</Text>
          <Pressable accessibilityRole="button" onPress={() => void visits.refetch()} style={styles.more}>
            <Text role="label">{t("pay.checkoutRetry")}</Text>
          </Pressable>
        </View>
      ) : rows === null ? (
        <Skeleton style={styles.rowsBone} />
      ) : rows.length === 0 ? (
        <Text role="small" tone="muted">{t(`tickets.empty.${kind}`)}</Text>
      ) : (
        rows.map((row) => <TicketRow key={row.key} row={row} go={go} />)
      )}
      {kind === "visits" && more ? (
        <Pressable accessibilityRole="button" disabled={visits.isFetchingNextPage} onPress={() => void visits.fetchNextPage()} style={styles.more}>
          <Text role="label">{t(visits.isFetchingNextPage ? "tickets.loadingMore" : "tickets.loadMore")}</Text>
        </Pressable>
      ) : null}
      {kind === "visits" && visits.isFetchNextPageError ? <Text role="small" tone="danger">{t("tickets.loadMoreFailed")}</Text> : null}
    </View>
  );
}

function TicketRow({ row, go }: { row: PlaceTicketRow; go: (path: string) => void }) {
  const to = row.path;
  return (
    <Pressable
      accessibilityRole={to ? "link" : undefined}
      accessibilityLabel={`${row.title}, ${row.sign ?? ""}${row.big}, ${row.status.label}`}
      disabled={!to}
      onPress={() => to && go(to)}
      style={({ pressed }) => [styles.row, pressed && pressedStyle]}
    >
      <View style={styles.flex}>
        <Text role="label" tone={row.muted ? "muted" : "ink"}>{row.title}</Text>
        {row.line ? <Text role="caption" tone="muted">{row.line}</Text> : null}
      </View>
      <View style={styles.rowEnd}>
        <Text role="numeric" tone={row.muted ? "muted" : "ink"}>{`${row.sign ?? ""}${row.big}`}</Text>
        <StatusBox status={row.status} />
      </View>
      {to ? <Icon name="chevron-right" size={16} color={colors.muted} /> : null}
    </Pressable>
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
    overflow: "hidden",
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
  row: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 56, paddingVertical: space.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  rowEnd: { alignItems: "flex-end", gap: 2 },
  tabs: { flexDirection: "row", gap: space.xs },
  tab: { flex: 1, minHeight: 40, borderRadius: radius.lg, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  tabOn: { backgroundColor: colors.ink },
  more: { alignSelf: "center", minHeight: 44, justifyContent: "center", paddingHorizontal: space.md },
  failed: { gap: space.xs },
  rowsBone: { height: 112, borderRadius: radius.xl },
  remove: { alignSelf: "center", minHeight: 44, justifyContent: "center", paddingHorizontal: space.md },
  howHead: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 44 },
  inPerson: { gap: space.xs, padding: space.md, backgroundColor: colors.fill, borderRadius: radius.xl },
  rule: { flexDirection: "row", gap: space.sm },
  ruleNumber: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  cardBone: { alignSelf: "center", width: "80%", aspectRatio: 1.586, borderRadius: radius["2xl"] },
  roundBone: { width: 52, height: 52, borderRadius: 26 },
  listBone: { height: 200, borderRadius: radius.panel },
});
