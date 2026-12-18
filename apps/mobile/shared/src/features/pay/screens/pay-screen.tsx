import { useQuery } from "@tanstack/react-query";
import { useIsFocused, useRouter } from "expo-router";
import { Image } from "expo-image";
import { useEffect, useState, type ReactNode } from "react";
import { Alert, Animated, Platform, Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { moneyLabel } from "@/generated/shared/lib/money";
import { CardMark } from "@/components/card-mark";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { landsIn, nextLanding, onlyLocked, SETTLING_READ_MS, walletQuery } from "@/features/wallet";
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
import { clockLabel, liveBid, bonusBpsAt, secondsLeftAt, wholePct } from "../bids";
import { useBids } from "../use-bids";

/** How often the Pay Bill tile reads the open bill while the Pay tab is in front. */
const OPEN_BILL_READ_MS = 10_000;

export function PayScreen({
  onList,
  onCode,
  onTickets,
  onCard,
  onMethod,
  onBid,
  onGift,
}: {
  /** Pay Bill or Buy Credits: that tile's list of places (MESITA-5207). */
  onList: (door: PayDoor) => void;
  onCode: (id: string) => void;
  onTickets: () => void;
  /** A credit row: the place's Loyalty Card, never the QR. */
  onCard: (placeId: string) => void;
  /** The Method tile: Payment methods, inside Pay. */
  onMethod: () => void;
  /** Bid Credits (MESITA-6543): Send a bid, or the live bid. */
  onBid: () => void;
  /** Gift Credits: pick the credit to send. */
  onGift: () => void;
}) {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // A purchase still confirming reads again until the server settles it.
  const credits = useQuery({
    ...walletQuery(payWalletFrom),
    refetchInterval: (query) => (query.state.data?.settling === true ? SETTLING_READ_MS : false),
  });
  const noCredits = credits.data?.credits.length === 0 && !credits.isError;
  const [pageHeight, setPageHeight] = useState(0);
  // Pay Bill is as tall as the credit tiles under it (Pato, MESITA-7259).
  const [creditHeight, setCreditHeight] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  // The Pay Bill tile follows the open bill while the tab is in front
  // (MESITA-5993): a ticket sent, paid or ended elsewhere shows within a read.
  const focused = useIsFocused();
  const openBill = useQuery({
    queryKey: ["open-bill"],
    queryFn: ({ signal }) => readPayCode({}, signal),
    refetchInterval: focused ? OPEN_BILL_READ_MS : false,
  });
  const bill = needsGuest(openBill.data?.bill ?? null) ? openBill.data?.bill ?? null : null;
  // BID CREDITS (MESITA-6543): the blue tile shows only while the `bids`
  // flag is on (the read answers null when it is off), and a live bid is the
  // first row, with its falling bonus.
  const bids = useBids(true).query;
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

  return (
    <View style={styles.page}>
      {/* THE PAY PAGE (MESITA-6779; E2, MESITA-6985): no header, a white page
          from the status bar down. Pay Bill (See your bill while a bill is
          open) first, a live bid, Buy, Bid and Gift Credits in three, then
          the grey Method and Tickets half tiles and the grey My Credits box. */}
      {/* THE PAGE IS ONE SCREEN TALL (MESITA-6986): the content takes the
          scroller's own height, so the Credits box ends above the tab bar
          and its rows scroll inside it. A screen too short for the tiles
          and a 200 box (under 560) scrolls the page instead. */}
      <ScrollView
        style={styles.body}
        onLayout={(e) => setPageHeight(e.nativeEvent.layout.height)}
        contentContainerStyle={[styles.bodyContent, { paddingTop: insets.top + space.sm }, pageHeight >= 560 ? { height: pageHeight } : null]}
      >
        {/* ONE OVER THREE (Pato, MESITA-7233): Pay Bill is a tile like the
            other three, as wide as all of them together and as tall as them. */}
        <Pressable
          accessibilityRole="button"
          testID="pay-bill"
          accessibilityLabel={bill ? `${t("pay.tile.seeBill")}, ${bill.place.name ?? t("pay.pending.yourBill")}` : t("pay.payBill")}
          onPress={() => (bill ? onCode(bill.place.id ?? "") : onList("pay"))}
          style={({ pressed }) => [styles.tile, styles.tileBill, { minHeight: creditHeight }, pressed && pressedStyle]}
        >
          <View style={[styles.mark, { backgroundColor: colors.wine }]}>
            <Icon strokeWidth={2.25} name="qr" size={24} color={colors.paper} />
          </View>
          <Text role="payLine" tone="wine" numberOfLines={1}>{bill ? t("pay.tile.seeBill") : t("pay.payBill")}</Text>
          <Text role="small" style={styles.billLine} numberOfLines={bill ? 1 : 2}>
            {bill
              ? `${bill.place.name ?? t("pay.pending.yourBill")} · ${moneyLabel(bill.quote ? bill.quote.outsideCents : (bill.billCents ?? 0) + bill.tipCents, bill.currency)}`
              : t("pay.tile.pay")}
          </Text>
          {bill ? <Text role="small" style={styles.billLine} numberOfLines={1}>{pendingLine(bill, now, skew)}</Text> : null}
        </Pressable>
        {live && bids.data ? (
          <LiveBidRow
            time={clockLabel(Math.floor(secondsLeftAt(live, bids.data.readAt, now)))}
            pct={wholePct(bonusBpsAt(live, bids.data.readAt, now))}
            onPress={onBid}
          />
        ) : null}
        <View style={styles.pair} onLayout={(e) => setCreditHeight(e.nativeEvent.layout.height)}>
          <CreditTile
            title={t("app.label.buyCredits")}
            line={t("pay.tile.prepay")}
            wash={colors.prepayWash}
            ink="prepayInk"
            soft="prepayInkSoft"
            mark={<Text role="title" tone="paper" style={styles.percent}>%</Text>}
            onPress={() => onList("prepay")}
          />
          {bidsOn ? (
            <CreditTile
              title={t("bids.tile")}
              line={t("bids.tileLine")}
              tag={BIDS_SOON ? t("bids.soon.tag") : undefined}
              wash={colors.bidWash}
              ink="bidInk"
              soft="bidInkSoft"
              mark={<Icon strokeWidth={2.25} name="gavel" size={24} color={colors.paper} />}
              onPress={onBid}
            />
          ) : null}
          <CreditTile
            testID="gift-credits"
            title={t("pay.label.giftCredits")}
            line={t("pay.tile.gift")}
            wash={colors.giftWash}
            ink="giftInk"
            soft="giftInkSoft"
            mark={<Icon strokeWidth={2.25} name="gift" size={24} color={colors.paper} />}
            onPress={onGift}
          />
        </View>
        {/* Method and Tickets under the credit tiles, over My Credits (Pato,
            MESITA-7232): the colors together on top, the grey below. */}
        <View style={styles.pair}>
          <MethodTile focused={focused} onPress={onMethod} />
          <HalfTile mark={<Icon strokeWidth={2} name="ticket" size={18} />} title={t("app.label.tickets")} onPress={onTickets} />
        </View>
        <View style={styles.box}>
          {/* The title heads the box; with no credit it sits in the middle
              over its line instead (Pato, MESITA-7391). */}
          {noCredits ? null : (
            <View style={styles.boxHead}>
              <View style={styles.greyMark}>
                <Icon strokeWidth={2} name="wallet" size={18} />
              </View>
              <Text role="payLine" accessibilityRole="header">{t("pay.myCredits")}</Text>
            </View>
          )}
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
          ) : noCredits ? (
            <View style={styles.middle}>
              <View style={[styles.mark, styles.emptyMark]}>
                <Icon strokeWidth={2} name="wallet" size={24} />
              </View>
              <Text role="payLine" accessibilityRole="header">{t("pay.myCredits")}</Text>
              <Text role="small" tone="muted" accessibilityLiveRegion="polite" style={styles.centered}>
                {t(credits.data.settling ? "pay.card.confirming" : "pay.emptyLine")}
              </Text>
            </View>
          ) : (
            // THE ROWS SCROLL INSIDE THE BOX (MESITA-6986, Pato: "the credits
            // box must be scrollable"): the tiles above stay put.
            <ThinScroll contentContainerStyle={styles.rows}>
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
              {/* THE LAST ROW ADDS A PLACE (MESITA-6986, Pato: "the last item
                  must be a special placeholder to add a place"): a dashed
                  row with a plus; it only says how a place gets here. */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("pay.addPlace")}
                onPress={() => Alert.alert(t("pay.addPlace"), t("pay.addPlaceSay"))}
                style={({ pressed }) => [styles.row, styles.addRow, pressed && pressedStyle]}
              >
                <View style={[styles.photo, styles.addPlus]}>
                  <Icon strokeWidth={2} name="plus" size={18} color={colors.ink} />
                </View>
                <View style={styles.flex}>
                  <Text role="strong" numberOfLines={1}>{t("pay.addPlace")}</Text>
                  <Text role="small" tone="muted" numberOfLines={1}>{t("pay.addPlaceLine")}</Text>
                </View>
              </Pressable>
            </ThinScroll>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

/** Buy, Bid or Gift Credits (MESITA-7232): a third of the row, its circle
 *  over its name and what it does, all three the same height. `tag` is a
 *  small white pill on the circle: Soon, on Bid Credits (Pato). */
function CreditTile({
  title,
  line,
  wash,
  ink,
  soft,
  mark,
  tag,
  onPress,
  testID,
}: {
  title: string;
  line: string;
  wash: string;
  ink: "prepayInk" | "bidInk" | "giftInk";
  soft: "prepayInkSoft" | "bidInkSoft" | "giftInkSoft";
  mark: ReactNode;
  tag?: string;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      testID={testID}
      accessibilityLabel={tag ? `${title}. ${tag}. ${line}` : `${title}. ${line}`}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, styles.creditTile, { backgroundColor: wash }, pressed && pressedStyle]}
    >
      <View style={[styles.mark, { backgroundColor: colors[ink] }]}>
        {mark}
        {tag ? (
          <View style={[styles.tag, { borderColor: wash }]}>
            <Text role="button" tone={ink} numberOfLines={1}>{tag}</Text>
          </View>
        ) : null}
      </View>
      <Text role="payLine" tone={ink} numberOfLines={1} adjustsFontSizeToFit>{title}</Text>
      <Text role="small" tone={soft} numberOfLines={2} style={styles.centered}>{line}</Text>
    </Pressable>
  );
}

/** A SCROLLER WITH A BAR THAT STAYS (MESITA-6986, Pato: "always display
 *  scrollbar at the right, like really thin and subtle and clean"): the
 *  platform's own bar hides, and a 3px grey thumb on a faint track sits at
 *  the right edge whenever the rows overflow, moving as they scroll. */
function ThinScroll({ contentContainerStyle, children }: { contentContainerStyle: StyleProp<ViewStyle>; children: React.ReactNode }) {
  const [box, setBox] = useState(0);
  const [content, setContent] = useState(0);
  const [y] = useState(() => new Animated.Value(0));
  const overflow = content > box + 1 && box > 0;
  const thumb = overflow ? Math.max(28, (box * box) / content) : 0;
  const travel = box - thumb - 8;
  const top = overflow
    ? y.interpolate({ inputRange: [0, content - box], outputRange: [4, 4 + travel], extrapolate: "clamp" })
    : 0;
  return (
    <View style={styles.flex} onLayout={(e) => setBox(e.nativeEvent.layout.height)}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={contentContainerStyle}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onContentSizeChange={(_, h) => setContent(h)}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y } } }], { useNativeDriver: false })}
      >
        {children}
      </ScrollView>
      {overflow ? (
        <View pointerEvents="none" style={styles.track}>
          <Animated.View style={[styles.thumb, { height: thumb, top }]} />
        </View>
      ) : null}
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
  // MESITA-7124: a place whose Commerce account ended shows what is locked.
  const locked = onlyLocked(row);
  const amount = locked ? t("pay.row.locked", { amount: moneyLabel(row.lockedCents, row.currency) }) : moneyLabel(row.availableCents, row.currency);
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
        accessibilityLabel={row.gone ? `${row.name}. ${t("pay.row.askSupport")}` : `${row.name}, ${locked ? amount : t("pay.code.inCredits", { amount })}${pill ? `, ${pill}` : ""}`}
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
          <Icon strokeWidth={2} name="gift" size={17} color={colors.onInk} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** THE METHOD TILE (MESITA-6212, a tile since MESITA-6779): the word and the
 *  mark of the way a purchase pays now (method.ts's defaultMethod, the answer
 *  Me › Method and the buy screen give): Visa, Google Pay; the plain card when
 *  nothing is saved (Pato, MESITA-7134). Read again each time Pay comes to the
 *  front. */
function MethodTile({ focused, onPress }: { focused: boolean; onPress: () => void }) {
  const t = useT();
  const read = useQuery({ queryKey: ["pay-method"], queryFn: ({ signal }) => readPayMethod(signal), enabled: focused });
  const testMode = read.data?.testMode ?? false;
  const ready = useQuery({
    queryKey: ["wallet-ready", testMode],
    queryFn: () => walletReady(testMode),
    enabled: read.isSuccess && (Platform.OS === "android" || (Platform.OS === "ios" && !!env.appleMerchantId)),
    staleTime: Infinity,
  });
  const lastCard = useQuery({ queryKey: LAST_CARD_KEY, queryFn: readLastCard, staleTime: Infinity });
  const way = read.data
    ? defaultMethod({
        stored: read.data.stored,
        cards: read.data.cards,
        remembered: lastCard.data ?? null,
        wallet: phoneHasWallet({ os: Platform.OS, appleMerchantId: env.appleMerchantId, deviceReady: ready.data === true }),
      })
    : null;
  const mark = !way ? null : way.kind === "card" ? way.card : way.kind;
  const says = !way ? undefined : way.kind === "card" ? cardDots(way.card) : way.kind === "apple_pay" ? "Apple Pay" : "Google Pay";
  return <HalfTile mark={<CardMark of={mark} />} title={t("pay.method.title")} says={says} onPress={onPress} />;
}

/** Method or Tickets: a grey half tile, its mark in a white circle beside its
 *  name, the two centred together as the Credits title is (Pato, MESITA-7388),
 *  never a second line (Pato, MESITA-7134). `says` is for a screen reader. */
function HalfTile({ mark, title, says, onPress }: { mark: ReactNode; title: string; says?: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={says ? `${title}. ${says}` : title} onPress={onPress} style={({ pressed }) => [styles.halfTile, pressed && pressedStyle]}>
      <View style={styles.greyMark}>{mark}</View>
      <Text role="payLine" numberOfLines={1} adjustsFontSizeToFit style={styles.halfWord}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  centered: { textAlign: "center" },
  digits: { fontVariant: ["tabular-nums"] },
  page: { flex: 1, backgroundColor: colors.paper },
  body: { flex: 1 },
  bodyContent: { flexGrow: 1, paddingHorizontal: space.sm, paddingBottom: space.sm, gap: space.sm },
  live: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: 14, borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  liveMark: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.meHero, alignItems: "center", justifyContent: "center" },
  // Every money tile: a 48 circle over a bold name and a line.
  tile: { borderRadius: radius.panel, paddingVertical: space.lg, paddingHorizontal: 6, gap: space.xs, alignItems: "center" },
  // Wine, never black (Pato, MESITA-6968).
  // K7 pastels (MESITA-6983): rose, mint and sky tiles, dark words, a dark circle.
  tileBill: { justifyContent: "center", backgroundColor: colors.billWash },
  billLine: { color: colors.billInkSoft, textAlign: "center" },
  mark: { width: 48, height: 48, borderRadius: 24, marginBottom: space.sm, alignItems: "center", justifyContent: "center" },
  percent: { fontWeight: weight.bold },
  // Centred on the circle's foot, under the gavel (Pato, MESITA-7391).
  tag: { position: "absolute", bottom: -12, paddingHorizontal: 7, paddingVertical: 1, borderRadius: radius.full, borderWidth: 2, backgroundColor: colors.paper },
  pair: { flexDirection: "row", gap: space.sm },
  creditTile: { flex: 1, minWidth: 0 },
  halfTile: { flex: 1, minWidth: 0, minHeight: 60, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.panel, backgroundColor: colors.fill },
  halfWord: { flexShrink: 1 },
  // Every grey box's mark: one white circle, wide enough for a card's logo.
  greyMark: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center" },
  emptyMark: { backgroundColor: colors.paper },
  // My Credits fills what is left of the page, never under 200.
  // E2: light grey boxes on the white page, My Credits' mark and title
  // centred over a thin line, its rows under it (Pato, MESITA-7388).
  box: { flex: 1, minHeight: 200, borderRadius: radius.panel, backgroundColor: colors.fill, overflow: "hidden" },
  boxHead: { minHeight: 60, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: space.lg, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  addRow: { borderStyle: "dashed", backgroundColor: "transparent", paddingRight: space.md },
  addPlus: { backgroundColor: colors.paper, alignItems: "center", justifyContent: "center" },
  // Scrollbar: a faint 3px track inset 3 from the right, a grey thumb.
  track: { position: "absolute", top: 0, bottom: 0, right: 3, width: 3 },
  thumb: { position: "absolute", left: 0, width: 3, borderRadius: 1.5, backgroundColor: colors.muted, opacity: 0.45 },
  // Rows 4 apart (MESITA-6986, Pato: "less space between each place card").
  rows: { padding: space.sm, paddingRight: space.sm + 6, gap: space.xs },
  // Shorter rows (MESITA-6986, Pato: "keep bars of places smaller"): 46 tall,
  // a 36 photo and a 36 gift button.
  row: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 5, paddingLeft: 8, paddingRight: 5, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  rowOpen: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: space.md },
  bone: { backgroundColor: colors.bone },
  photo: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: colors.bone },
  amounts: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  pill: { minHeight: 20, flexDirection: "row", alignItems: "center", gap: space.xs, paddingHorizontal: space.sm, borderRadius: 10, backgroundColor: colors.bonusPill },
  gift: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.meHero, alignItems: "center", justifyContent: "center" },
  gone: { opacity: disabledOpacity },
  settling: { paddingHorizontal: space.xs },
  middle: { flex: 1, padding: 20, gap: space.xs, alignItems: "center", justifyContent: "center" },
  retry: { minHeight: 44, justifyContent: "center" },
});
