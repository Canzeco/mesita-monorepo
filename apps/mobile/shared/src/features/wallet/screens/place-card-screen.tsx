import { useQuery } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { placeDetailQuery } from "@/features/place";
import { moneyLabel } from "@/generated/shared/lib/money";
import { bestVoucherPct } from "@/generated/shared/lib/offers";
import { features, placePath } from "@/lib/app-features";
import { EdgeError } from "@/lib/edge";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import { bonusLines } from "../bonus-lines";
import { cardDoors } from "../card-doors";
import { onlyLocked, refundPath, SETTLING_READ_MS, toWallet, walletQuery, type WalletRead } from "../api";
import { Square } from "../components/card-actions";
import { HowItWorks } from "../components/how-it-works";
import { PlaceCard } from "../components/place-card";
import { Tickets } from "../components/place-tickets-panel";
import { PoweredBy } from "../components/powered-by";
import { landings } from "../entries";
import { useCardHolder } from "../holder";
import { cardNote, cardOfMine, myPlacesQuery } from "../my-places";
import { refundRows } from "../place-tickets";

// A PLACE'S CARD, IN MESITA MINI (MESITA-8095; the canvas board PlaceNext) AND
// IN MESITA (MESITA-8099; Pato, 2026-12-28: "haz el mismo diseño"). A
// card tapped in the Wallet pushes this page: it slides in from the right as
// every pushed page does, and the phone's own Reduce Motion stills it. Top to
// bottom: the dark band with Back; on the same dark ground the place's card
// (its credits, one line for each bonus still to land, the guest's name) and
// three squares of one size, Buy Credits green, Pay Bill pink, Gift Credits
// white; then this place's tickets, Vouchers · Bills · Gifts · Refunds; How it
// works. Mesita's band has one pill, Card, at the right (Pato: "deja Card y
// ya", no Place beside it) and the card's own name opens the place's page; in
// Mini there is no such page. Bids are not here: a live one is on Pay, all of
// them in Me › Tickets. No stamps and nothing of Loyalty (off, MESITA-8090), and no
// Remove from Wallet (Pato, 2026-12-27: a card is never removed). Every
// amount and every yes or no is the server's.

/** The clocks on the card count minutes. */
const TICK_MS = 15_000;
/** Where the guest's cards are: Pay in Mesita, the Wallet in Mini. */
const HOME = features.discoveryInBar ? "/pay" : "/";

/** The card page's view of the one wallet read: the loyalty cards, this
 *  guest's refunds, and where a purchase is still being confirmed. */
function view(read: WalletRead) {
  return { ...toWallet(read), refunds: read.refunds, confirming: read.purchases.filter((p) => p.ticket_status !== "failed").map((p) => p.place_id) };
}

export function PlaceCardScreen({ placeId, billPlaceId, takesBids = false }: {
  placeId: string;
  /** The place of an open bill (features/pay reads it), or null. */
  billPlaceId: string | null;
  /** The place takes a bid now (features/pay reads it): Buy Credits is on. */
  takesBids?: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const back = () => (router.canGoBack() ? router.back() : router.replace(HOME));
  const go = (path: string) => router.push(path as Href);
  // A purchase still confirming is said on the page and read again until the
  // server settles it.
  const wallet = useQuery({
    ...walletQuery(view),
    refetchInterval: (query) => (query.state.data?.settling === true ? SETTLING_READ_MS : false),
  });
  // The place's own row says what is on there; a place the guest holds
  // nothing at yet has no wallet row, and its card is drawn from this one.
  const mine = useQuery({ ...myPlacesQuery, select: (places) => places.find((p) => p.place_id === placeId) ?? null });
  const own = mine.data ?? null;
  // The read Buy Credits' own page makes: the address, and what is on sale.
  const place = useQuery({ ...placeDetailQuery(placeId), enabled: placeId !== "" }).data ?? null;
  const holder = useCardHolder();
  const card = wallet.data?.cards.find((c) => c.placeId === placeId) ?? (own ? cardOfMine(own, own.name ?? t("pay.label.aMesitaPlace")) : null);
  const settling = wallet.data?.settling === true;
  const [now, setNow] = useState(() => Date.now());
  const counting = card ? landings(card.entries, now).length > 0 : false;
  useEffect(() => {
    if (!counting) return;
    const id = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(id);
  }, [counting]);

  // Not one of the guest's places: back to the cards. Not while a purchase here is
  // still confirming: a first one brings the card with it (MESITA-3617).
  useEffect(() => {
    if (wallet.data && !card && !settling && !mine.isLoading && !mine.isError) router.replace(HOME);
  }, [wallet.data, card, settling, router, mine.isLoading, mine.isError]);

  const frame = (children: ReactNode) => (
    <View style={styles.page}>
      <View style={[styles.band, { paddingTop: insets.top }]}>
        <View style={styles.bar}>
          <Pressable accessibilityRole="button" accessibilityLabel={t("app.label.back")} hitSlop={space.sm} onPress={back} style={({ pressed }) => [styles.back, pressed && pressedStyle]}>
            <Icon name="chevron-left" size={22} strokeWidth={2} color={colors.onInk} />
          </Pressable>
          {features.discoveryInBar ? (
            <View style={styles.track}>
              <View style={styles.pill}>
                <Text role="paySmall" accessibilityRole="header" maxFontSizeMultiplier={1.3}>{t("app.label.card")}</Text>
              </View>
            </View>
          ) : null}
        </View>
      </View>
      {children}
    </View>
  );

  if ((wallet.isError && !wallet.data) || (mine.isError && !card)) {
    const err = wallet.error ?? mine.error;
    return frame(
      <ErrorState
        title={t("pay.wallet.creditFailed")}
        message={t("pay.checkConnection")}
        offline={err instanceof EdgeError && err.kind === "network"}
        onRetry={() => {
          void wallet.refetch();
          void mine.refetch();
        }}
      />,
    );
  }
  if (!card || !wallet.data) {
    return frame(
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.dark}>
          <Skeleton style={styles.cardBone} />
          <View style={styles.squares}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} style={styles.squareBone} />
            ))}
          </View>
          {settling ? <Text role="small" tone="onInkSoft" accessibilityLiveRegion="polite">{t("pay.card.confirming")}</Text> : null}
        </View>
      </ScrollView>,
    );
  }

  const id = encodeURIComponent(card.placeId);
  // MESITA-7124: the place's Merchant account ended and its credit locked.
  const locked = onlyLocked(card);
  const amount = moneyLabel(locked ? card.lockedCents : Math.max(0, card.availableCents), card.currency);
  const { bonuses, more } = locked ? { bonuses: [], more: null } : bonusLines(card, now);
  // What waits here, one line, the most pressing: a bill, a purchase being
  // confirmed, a refund. The bonus has its own lines and Loyalty is off.
  const waits = own ? cardNote({ ...own, card_owed: false, pending_cents: 0 }, { bill: card.placeId === billPlaceId, confirming: wallet.data.confirming.includes(card.placeId) }) : null;
  const note = waits ? { icon: waits.icon, text: t(waits.key, waits.cents == null ? {} : { amount: moneyLabel(waits.cents, card.currency) }) } : null;
  const said = [
    t(locked ? "pay.card.lockedLabel" : "pay.card.label", { place: card.name, amount }),
    note?.text,
    ...bonuses.map((bonus) => t("pay.mini.card.bonusIn", { amount: bonus.amount, time: bonus.left })),
    more,
    holder,
  ].filter(Boolean).join(", ");

  // The three squares never leave the page: one that is off here is dimmed
  // and says so. Whether each is on is the server's answer for this place.
  const off = t("pay.pick.notAvailable");
  const doors = cardDoors({ card, own, canSend: wallet.data.canSend, takesBids });
  // The highest bonus on sale here now (Pato, 2026-12-28: "siempre pon el bono más alto").
  const pct = doors.buy ? bestVoucherPct(place?.money) : 0;
  const held = card.spendableCents < card.availableCents;

  return frame(
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.lg }]}>
      <View style={styles.dark}>
        <PlaceCard
          place={{ name: card.name, photo: card.photo, address: card.address?.trim() || place?.address.trim() || null, color: card.color }}
          amount={amount}
          locked={locked}
          note={note}
          bonuses={bonuses}
          more={more}
          holder={holder}
          label={said}
          // Discovery's one door is in Me: the card leads to no place page (MESITA-8122).
          onPlace={features.discoveryInBar && !card.gone ? { label: `${t("pay.label.viewPlace")}, ${card.name}`, onPress: () => go(placePath(card.placeId)) } : undefined}
        />
        <View style={styles.squares}>
          <Square
            look="buy"
            icon="percent"
            name={t("app.label.buyCredits")}
            line={doors.buy ? (pct > 0 ? t("pay.mini.card.upTo", { pct }) : null) : off}
            dim={!doors.buy}
            onPress={doors.buy ? () => go(`/place/${id}/offers`) : undefined}
          />
          <Square look="pay" icon="qr" name={t("pay.label.payBill")} line={doors.pay ? t("pay.mini.card.atPlace") : off} dim={!doors.pay} onPress={doors.pay ? () => go(`/pay/code?placeId=${id}`) : undefined} />
          <Square
            look="gift"
            icon="gift"
            name={t("pay.label.giftCredits")}
            line={doors.gift ? t("pay.mini.card.toFriend") : off}
            dim={!doors.gift}
            // Off with something held: a tap says why (it is still on its way, or nothing is here yet).
            onPress={doors.gift ? () => go(`/wallet/place/${id}/send`) : doors.giftBlocked ? () => Alert.alert(t(doors.giftBlocked ?? "")) : undefined}
          />
        </View>
        {card.gone ? <Text role="small" tone="onInkSoft">{t("pay.card.gone")}</Text> : null}
        {settling ? <Text role="small" tone="onInkSoft" accessibilityLiveRegion="polite">{t("pay.card.confirming")}</Text> : null}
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
        {held ? <Text role="small" tone="onInkSoft">{t("pay.card.held")}</Text> : null}
      </View>
      <Tickets card={card} gifts={wallet.data.gifts.filter((g) => g.place_id === card.placeId)} refunds={refundRows(wallet.data.refunds, card.placeId)} now={now} go={go} />
      <View style={styles.foot}>
        <HowItWorks grey />
        <PoweredBy />
      </View>
    </ScrollView>,
  );
}

const styles = StyleSheet.create({
  digits: { fontVariant: ["tabular-nums"] },
  page: { flex: 1, backgroundColor: colors.paper },
  // Mini's dark band (mini-header.tsx), with Back where the wordmark stands.
  band: { backgroundColor: colors.ink },
  bar: { minHeight: 56, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.lg },
  track: { minHeight: 44, padding: space.xs, borderRadius: radius.full, backgroundColor: colors.subPageTrack },
  pill: { flex: 1, justifyContent: "center", paddingHorizontal: space.md, borderRadius: radius.full, backgroundColor: colors.paper },
  back: { width: 44, height: 44, borderRadius: radius.full, backgroundColor: colors.subPageTrack, alignItems: "center", justifyContent: "center" },
  content: { flexGrow: 1 },
  // The band's ground runs on under the card and its squares, and ends round.
  dark: { backgroundColor: colors.ink, padding: space.lg, paddingTop: space.sm, gap: space.lg, borderBottomLeftRadius: radius.panel, borderBottomRightRadius: radius.panel },
  squares: { flexDirection: "row", gap: space.lg },
  refund: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  foot: { padding: space.lg, gap: space.sm },
  cardBone: { width: "100%", height: 208, borderRadius: radius.panel },
  squareBone: { flex: 1, height: 96, borderRadius: radius.panel },
});
