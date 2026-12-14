import { useQuery } from "@tanstack/react-query";
import { useIsFocused, useRouter } from "expo-router";
import { Image } from "expo-image";
import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { moneyLabel } from "@/generated/shared/lib/money";
import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { useActiveLocation } from "@/features/discovery";
import { landsIn, nextLanding, SETTLING_READ_MS, walletQuery } from "@/features/wallet";
import { BIDS_SOON } from "@/lib/bids-soon";
import { env } from "@/lib/env";
import { useT } from "@/lib/i18n/useT";
import { colors, disabledOpacity, pressedStyle, radius, space, weight } from "@/theme";

import { payWalletFrom, readPayCode, readPayMethod, type Credit } from "../api";
import { LAST_CARD_KEY, readLastCard } from "../last-card";
import { cardDots, defaultMethod, phoneHasWallet } from "../method";
import { pendingLine } from "../open-bill";
import { walletReady } from "../wallet-sheet";
import type { PayDoor } from "../places";
import { clockSkew, needsGuest } from "../visit";
import { PlacesSheet } from "./places-screen";
import { clockLabel, liveBid, bonusBpsAt, secondsLeftAt, wholePct } from "../bids";
import { useBids } from "../use-bids";

/** How often the Pay Bill tile reads the open bill while the Pay tab is in front. */
const OPEN_BILL_READ_MS = 10_000;

export function PayScreen({
  signedIn,
  onSignIn,
  onPlace,
  onCode,
  onTickets,
  onCard,
  onMethod,
  onBid,
  initialDoor = null,
}: {
  signedIn: boolean;
  onSignIn: () => void;
  /** Buy Credits at a place: its Offers, with the tapped voucher picked. */
  onPlace: (id: string, voucher?: string) => void;
  onCode: (id: string) => void;
  onTickets: () => void;
  /** A credit row: the place's Loyalty Card, never the QR. */
  onCard: (placeId: string) => void;
  /** The Method tile: Me › Method. */
  onMethod: () => void;
  /** Bid Credits (MESITA-6543): Send a bid, or the live bid. */
  onBid: () => void;
  /** `?tab=prepay|pay` (the web's pay modal address): opens that list. */
  initialDoor?: PayDoor | null;
}) {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const location = useActiveLocation();
  const at = location.location ? { lat: location.location.lat, lng: location.location.lng } : null;
  // The places are read by the sheet, one batch at a time, only while it is
  // open (MESITA-5323).
  // A purchase still confirming reads again until the server settles it.
  const credits = useQuery({
    ...walletQuery(payWalletFrom),
    enabled: signedIn,
    refetchInterval: (query) => (query.state.data?.settling === true ? SETTLING_READ_MS : false),
  });
  const [open, setOpen] = useState(false);
  // The tile that opened the list: its title and order (MESITA-5207).
  const [door, setDoor] = useState<PayDoor>("pay");
  const openList = (d: PayDoor) => {
    setDoor(d);
    setOpen(true);
  };
  // A deep link's door opens once, the first time it is given.
  const opened = useRef<PayDoor | null>(null);
  useEffect(() => {
    if (!signedIn || !initialDoor || opened.current === initialDoor) return;
    opened.current = initialDoor;
    setDoor(initialDoor);
    setOpen(true);
  }, [signedIn, initialDoor]);
  const [now, setNow] = useState(() => Date.now());
  // The Pay Bill tile follows the open bill while the tab is in front
  // (MESITA-5993): a ticket sent, paid or ended elsewhere shows within a read.
  const focused = useIsFocused();
  const openBill = useQuery({
    queryKey: ["open-bill"],
    queryFn: ({ signal }) => readPayCode({}, signal),
    enabled: signedIn,
    refetchInterval: focused ? OPEN_BILL_READ_MS : false,
  });
  const bill = needsGuest(openBill.data?.bill ?? null) ? openBill.data?.bill ?? null : null;
  // BID CREDITS (MESITA-6543): the blue tile shows only while the `bids`
  // flag is on (the read answers null when it is off), and a live bid is the
  // first row, with its falling bonus.
  const bids = useBids(signedIn).query;
  // Coming soon (MESITA-6839): the tile shows with the flag off, marked Soon.
  const bidsOn = BIDS_SOON || !!bids.data;
  const live = bids.data ? liveBid(bids.data.bids) : null;
  const skew = openBill.data ? (clockSkew(openBill.data.serverTime, openBill.data.readAt) ?? 0) : 0;
  const landing = credits.data?.credits.some((row) => nextLanding(row.pending, now)) ?? false;
  const ticking = focused && (!!bill || !!live || landing);
  useEffect(() => {
    if (!ticking) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [ticking]);

  if (!signedIn) {
    return (
      <View style={styles.signedOut}>
        <Text role="heading">Pay</Text>
        {/* The web's signed-out line (sign-in's value line, MESITA-5994). */}
        <Text role="body" tone="muted">{t("signIn.valueLine")}</Text>
        <Pressable accessibilityRole="button" onPress={onSignIn} style={styles.signIn}>
          <Text role="strong" tone="onInk">Sign in</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.page}>
      {/* THE PAY PAGE (MESITA-6779, the canvas Pato approved): no header, the
          grey page from the status bar down. A live bid first, then Pay Bill
          as one wide black tile (See your bill while a bill is open), green
          Buy Credits beside blue Bid Credits, the Method and Tickets half
          tiles, and the white My Credits box. */}
      <ScrollView style={styles.body} contentContainerStyle={[styles.bodyContent, { paddingTop: insets.top + space.sm }]}>
        {live && bids.data ? (
          <LiveBidRow
            time={clockLabel(Math.floor(secondsLeftAt(live, bids.data.readAt, now)))}
            pct={wholePct(bonusBpsAt(live, bids.data.readAt, now))}
            onPress={onBid}
          />
        ) : null}
        <Pressable
          accessibilityRole="button"
          testID="pay-bill"
          accessibilityLabel={bill ? `${t("pay.tile.seeBill")}, ${bill.place.name ?? t("pay.pending.yourBill")}` : t("pay.payBill")}
          onPress={() => (bill ? onCode(bill.place.id ?? "") : openList("pay"))}
          style={({ pressed }) => [styles.tile, styles.tileBill, pressed && pressedStyle]}
        >
          <View style={[styles.mark, { backgroundColor: colors.paper }]}>
            <Icon strokeWidth={2.25} name="qr" size={26} color={colors.ink} />
          </View>
          <Text role="payTitle" tone="onInk" numberOfLines={1}>{bill ? t("pay.tile.seeBill") : t("pay.payBill")}</Text>
          <Text role="small" style={styles.billLine} numberOfLines={1}>
            {bill
              ? `${bill.place.name ?? t("pay.pending.yourBill")} · ${moneyLabel(bill.quote ? bill.quote.outsideCents : (bill.billCents ?? 0) + bill.tipCents, bill.currency)}`
              : t("pay.tile.pay")}
          </Text>
          {bill ? <Text role="small" style={styles.billLine} numberOfLines={1}>{pendingLine(bill, now, skew)}</Text> : null}
        </Pressable>
        <View style={styles.pair}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Buy Credits. ${t("pay.tile.prepay")}`}
            onPress={() => openList("prepay")}
            style={({ pressed }) => [styles.tile, styles.half, { backgroundColor: colors.prepay }, pressed && pressedStyle]}
          >
            <View style={[styles.mark, { backgroundColor: colors.ink }]}>
              <Text role="title" tone="prepay" style={styles.percent}>%</Text>
            </View>
            <Text role="payTitle" tone="onPrepay" numberOfLines={1}>Buy Credits</Text>
            <Text role="small" tone="onPrepaySoft" numberOfLines={2} style={styles.centered}>{t("pay.tile.prepay")}</Text>
          </Pressable>
          {bidsOn ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t("bids.tile")}. ${t(BIDS_SOON ? "bids.soon.soon" : "bids.tileLine")}`}
              onPress={onBid}
              style={({ pressed }) => [styles.tile, styles.half, { backgroundColor: colors.bid }, pressed && pressedStyle]}
            >
              <View style={[styles.mark, { backgroundColor: colors.paper }]}>
                <Icon strokeWidth={2.25} name="gavel" size={26} color={colors.bid} />
              </View>
              <Text role="payTitle" tone="onBid" numberOfLines={1}>{t("bids.tile")}</Text>
              <Text role="small" tone="onBidSoft" numberOfLines={2} style={styles.centered}>{t(BIDS_SOON ? "bids.soon.soon" : "bids.tileLine")}</Text>
            </Pressable>
          ) : null}
        </View>
        <View style={styles.pair}>
          <MethodTile enabled={signedIn} focused={focused} onPress={onMethod} />
          <HalfTile icon="ticket" title="Tickets" line={t("pay.seeAll")} onPress={onTickets} />
        </View>
        <View style={styles.box}>
          <Text role="payTitle" accessibilityRole="header" style={styles.boxTitle}>{t("pay.myCredits")}</Text>
          {credits.isError ? (
            <View style={styles.middle}>
              <Text role="label">{t("pay.wallet.creditsFailed")}</Text>
              <Text role="small" tone="muted">{t("pay.checkConnection")}</Text>
              <Pressable accessibilityRole="button" onPress={() => void credits.refetch()} style={styles.retry}>
                <Text role="label">{t("pay.checkoutRetry")}</Text>
              </Pressable>
            </View>
          ) : credits.isPending ? (
            <View style={styles.rows}>
              <View style={[styles.row, styles.bone]} />
            </View>
          ) : credits.data.credits.length === 0 ? (
            <View style={styles.middle}>
              {credits.data.settling ? (
                <Text role="small" tone="muted" accessibilityLiveRegion="polite" style={styles.centered}>{t("pay.card.confirming")}</Text>
              ) : (
                <>
                  <Text role="payTitle" style={styles.centered}>{t("pay.emptyTitle")}</Text>
                  <Text role="small" tone="muted" style={styles.centered}>{t("pay.emptyLine")}</Text>
                </>
              )}
            </View>
          ) : (
            <View style={styles.rows}>
              {credits.data.settling ? (
                <Text role="small" tone="muted" accessibilityLiveRegion="polite" style={styles.settling}>{t("pay.card.confirming")}</Text>
              ) : null}
              {credits.data.credits.map((row) => (
                <CreditRow
                  key={row.placeId}
                  row={row}
                  now={now}
                  onOpen={() => onCard(row.placeId)}
                  onGift={() => router.push({ pathname: "/wallet/place/[id]/send", params: { id: row.placeId } })}
                />
              ))}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Buy Credits. ${t("pay.anotherPlace")}`}
                onPress={() => openList("prepay")}
                style={({ pressed }) => [styles.row, styles.another, pressed && pressedStyle]}
              >
                <View style={[styles.photo, styles.plus]}>
                  <Icon strokeWidth={2.25} name="plus" size={20} />
                </View>
                <View style={styles.flex}>
                  <Text role="strong">Buy Credits</Text>
                  <Text role="small" tone="muted">{t("pay.anotherPlace")}</Text>
                </View>
                <Icon strokeWidth={2} name="chevron-right" size={20} color={colors.muted} />
              </Pressable>
            </View>
          )}
        </View>
      </ScrollView>
      <PlacesSheet
        door={door}
        open={open}
        at={location.location === undefined ? null : at}
        onClose={() => setOpen(false)}
        onDoor={setDoor}
        onPick={(id, voucher) => {
          setOpen(false);
          onPlace(id, voucher);
        }}
        onPay={(id) => {
          setOpen(false);
          onCode(id);
        }}
      />
    </View>
  );
}

/** The live bid (MESITA-6779): its clock and its falling bonus; opens it. */
function LiveBidRow({ time, pct, onPress }: { time: string; pct: string; onPress: () => void }) {
  const t = useT();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.live, pressed && pressedStyle]}>
      <View style={styles.liveMark}>
        <Icon strokeWidth={2} name="timer" size={22} color={colors.onInk} />
      </View>
      <View style={styles.flex}>
        <Text role="small" tone="muted" style={styles.digits}>{t("bids.row.time", { time })}</Text>
        <Text role="payLine">{t("bids.row.bonus", { pct })}</Text>
      </View>
      <Icon strokeWidth={2} name="chevron-right" size={20} color={colors.muted} />
    </Pressable>
  );
}

/** The guest's credits at one place: the photo, the name, the Available
 *  balance and, in green, the next bonus and when it lands; the row opens
 *  the place's card, the black round button Send Gift. A place that left
 *  Mesita says to ask support and opens nothing. */
function CreditRow({ row, now, onOpen, onGift }: { row: Credit; now: number; onOpen: () => void; onGift: () => void }) {
  const t = useT();
  const amount = moneyLabel(row.availableCents, row.currency);
  const next = nextLanding(row.pending, now);
  const pill = next
    ? t("pay.landing", { amount: `+${moneyLabel(next.cents, row.currency)}`, time: landsIn(next.at, now) })
    : row.pendingCents > 0
      ? t("pay.row.pending", { amount: `+${moneyLabel(row.pendingCents, row.currency)}` })
      : null;
  return (
    <View style={[styles.row, row.gone && styles.gone]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={row.gone ? `${row.name}. ${t("pay.row.askSupport")}` : `${row.name}, ${t("pay.code.inCredits", { amount })}${pill ? `, ${pill}` : ""}`}
        disabled={row.gone}
        onPress={onOpen}
        style={({ pressed }) => [styles.rowOpen, pressed && pressedStyle]}
      >
        {row.photo ? <Image source={{ uri: row.photo }} style={styles.photo} contentFit="cover" /> : <View style={styles.photo} />}
        <View style={styles.flex}>
          <Text role="strong" numberOfLines={1}>{row.name}</Text>
          <View style={styles.amounts}>
            <Text role="small" tone="muted" style={styles.digits}>{row.gone ? t("pay.row.askSupport") : amount}</Text>
            {pill ? (
              <View style={styles.pill}>
                <Icon strokeWidth={2.25} name="clock" size={12} color={colors.bonusPillInk} />
                <Text role="button" tone="bonusPillInk" numberOfLines={1} style={styles.digits}>{pill}</Text>
              </View>
            ) : null}
          </View>
        </View>
      </Pressable>
      {row.canGift ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t("pay.row.sendGift", { place: row.name })} onPress={onGift} style={({ pressed }) => [styles.gift, pressed && pressedStyle]}>
          <Icon strokeWidth={2} name="gift" size={20} color={colors.onInk} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** THE METHOD TILE (MESITA-6212, a tile since MESITA-6779): the one way a
 *  purchase pays now (method.ts's defaultMethod, the answer Me › Method and
 *  the buy screen give), or "Add method". Opens Me › Method. Read again each
 *  time Pay comes to the front. */
function MethodTile({ enabled, focused, onPress }: { enabled: boolean; focused: boolean; onPress: () => void }) {
  const t = useT();
  const read = useQuery({ queryKey: ["pay-method"], queryFn: ({ signal }) => readPayMethod(signal), enabled: enabled && focused });
  const testMode = read.data?.testMode ?? false;
  const ready = useQuery({
    queryKey: ["wallet-ready", testMode],
    queryFn: () => walletReady(testMode),
    enabled: enabled && read.isSuccess && (Platform.OS === "android" || (Platform.OS === "ios" && !!env.appleMerchantId)),
    staleTime: Infinity,
  });
  const lastCard = useQuery({ queryKey: LAST_CARD_KEY, queryFn: readLastCard, staleTime: Infinity, enabled });
  const way = read.data
    ? defaultMethod({
        stored: read.data.stored,
        cards: read.data.cards,
        remembered: lastCard.data ?? null,
        wallet: phoneHasWallet({ os: Platform.OS, appleMerchantId: env.appleMerchantId, deviceReady: ready.data === true }),
      })
    : null;
  const line = read.isPending ? "" : !way ? t("pay.method.add") : way.kind === "card" ? cardDots(way.card) : way.kind === "apple_pay" ? "Apple Pay" : "Google Pay";
  const icon = !way || way.kind === "card" ? "card" : way.kind === "apple_pay" ? "apple" : "google";
  return <HalfTile icon={icon} title={t("pay.method.title")} line={line} onPress={onPress} />;
}

/** Method or Tickets: a white half tile, its small framed icon, its name and
 *  one quiet line. */
function HalfTile({ icon, title, line, onPress }: { icon: IconName; title: string; line: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={line ? `${title}. ${line}` : title} onPress={onPress} style={({ pressed }) => [styles.halfTile, pressed && pressedStyle]}>
      <View style={styles.chip}>
        <Icon strokeWidth={2} name={icon} size={18} />
      </View>
      <View style={styles.flex}>
        <Text role="payTitle" numberOfLines={1} adjustsFontSizeToFit>{title}</Text>
        <Text role="small" tone="muted" numberOfLines={1}>{line}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  centered: { textAlign: "center" },
  digits: { fontVariant: ["tabular-nums"] },
  page: { flex: 1, backgroundColor: colors.page },
  body: { flex: 1 },
  bodyContent: { flexGrow: 1, paddingHorizontal: space.sm, paddingBottom: space.sm, gap: space.sm },
  live: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: 14, borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  liveMark: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.meHero, alignItems: "center", justifyContent: "center" },
  // The three money tiles: 183 tall, a 56 circle over a bold name and a line.
  tile: { minHeight: 183, borderRadius: radius.panel, padding: space.lg, gap: space.xs, alignItems: "center", justifyContent: "center" },
  tileBill: { backgroundColor: colors.meHero },
  billLine: { color: colors.onInk, opacity: 0.9, textAlign: "center" },
  mark: { width: 56, height: 56, borderRadius: 28, marginBottom: space.sm, alignItems: "center", justifyContent: "center" },
  percent: { fontWeight: weight.bold },
  pair: { flexDirection: "row", gap: space.sm },
  half: { flex: 1 },
  halfTile: { flex: 1, minWidth: 0, minHeight: 88, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 18, paddingVertical: 14, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  chip: { width: 40, height: 28, borderRadius: 7, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  // My Credits fills what is left of the page, never under 200.
  box: { flexGrow: 1, minHeight: 200, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, overflow: "hidden" },
  boxTitle: { paddingHorizontal: 20, paddingVertical: space.lg, borderBottomWidth: 1, borderBottomColor: colors.border },
  rows: { padding: space.sm, gap: space.sm },
  row: { minHeight: 58, flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 6, paddingLeft: 10, paddingRight: 6, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  rowOpen: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: space.md },
  another: { backgroundColor: colors.fill, borderColor: colors.fill, paddingRight: space.md },
  bone: { backgroundColor: colors.bone },
  photo: { width: 44, height: 44, borderRadius: radius.md, backgroundColor: colors.bone },
  plus: { backgroundColor: colors.paper, alignItems: "center", justifyContent: "center" },
  amounts: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  pill: { minHeight: 20, flexDirection: "row", alignItems: "center", gap: space.xs, paddingHorizontal: space.sm, borderRadius: 10, backgroundColor: colors.bonusPill },
  gift: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.meHero, alignItems: "center", justifyContent: "center" },
  gone: { opacity: disabledOpacity },
  settling: { paddingHorizontal: space.xs },
  middle: { flex: 1, padding: 20, gap: space.xs, alignItems: "center", justifyContent: "center" },
  retry: { minHeight: 44, justifyContent: "center" },
  signedOut: { flex: 1, backgroundColor: colors.paper, padding: space.xl, gap: space.md, justifyContent: "center" },
  signIn: { backgroundColor: colors.ink, borderRadius: radius.lg, minHeight: 48, alignItems: "center", justifyContent: "center" },
});
