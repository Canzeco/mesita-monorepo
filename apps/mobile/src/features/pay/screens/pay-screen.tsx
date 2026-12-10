import { useQuery } from "@tanstack/react-query";
import { useIsFocused, useRouter } from "expo-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { moneyLabel } from "@/generated/shared/lib/money";
import { HEADER_CONTROL, HEADER_HEIGHT } from "@/components/header";
import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { useActiveLocation } from "@/features/discovery";
import { AddCardDialog, SETTLING_READ_MS, walletQuery } from "@/features/wallet";
import { env } from "@/lib/env";
import { useT } from "@/lib/i18n/useT";
import { colors, disabledOpacity, pressedStyle, radius, space, text } from "@/theme";

import { payWalletFrom, readPayCode, readPayMethod, type Credit } from "../api";
import { LAST_CARD_KEY, readLastCard } from "../last-card";
import { cardTitle, defaultMethod, phoneHasWallet } from "../method";
import { pendingLine } from "../open-bill";
import { walletReady } from "../wallet-sheet";
import type { PayDoor } from "../places";
import { clockSkew, needsGuest } from "../visit";
import { PlacePhoto } from "./photo";
import { PlacesSheet } from "./places-screen";
import { clockLabel, liveBid, pctLabel, bonusBpsAt, secondsLeftAt } from "../bids";
import { useBids } from "./bid-screen";

/** How often Pending Tickets reads the open bill while the Pay tab is in front. */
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
  /** Buy Credits at a place: its Offers (the web's prepayPath). */
  onPlace: (id: string) => void;
  onCode: (id: string) => void;
  onTickets: () => void;
  /** A credit row: the place's Loyalty Card, never the QR. */
  onCard: (placeId: string) => void;
  /** The Payment Method row: Me › Method. */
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
  const [addCard, setAddCard] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // Pending Tickets follows the open bill while the tab is in front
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
  // flag is on (the read answers null when it is off), and a live bid sits
  // in Pending Tickets with its falling bonus.
  const bids = useBids(signedIn).query;
  const bidsOn = !!bids.data;
  const live = bids.data ? liveBid(bids.data.bids) : null;
  const skew = openBill.data ? (clockSkew(openBill.data.serverTime, openBill.data.readAt) ?? 0) : 0;
  useEffect(() => {
    if (!bill && !live) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [bill, live]);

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
      {/* Under the status bar, never behind it (MESITA-5435). */}
      <View style={[styles.head, { height: HEADER_HEIGHT + insets.top, paddingTop: insets.top }]}>
        <Text role="wordmark">Mesita</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Tickets" onPress={onTickets} style={styles.tickets}>
          <Icon strokeWidth={2.25} name="ticket" size={18} />
          <Text role="label">Tickets</Text>
        </Pressable>
      </View>
      {/* GREY GROUND, WHITE BOXES (Pato, MESITA-6339, the last web Pay page,
          MESITA-6257): the page is grey; Pending Tickets, Payment Method and
          Credits are one white box each, the tiles their colour. The
          boxes fit their rows and the page scrolls (Pato: "Fit its rows").
          ONE COLOUR PER ACTION (MESITA-6548): Buy Credits green, Pay Bill
          black with a white circle behind its QR, Bid Credits blue. */}
      <ScrollView style={styles.body} contentContainerStyle={[styles.bodyContent, { paddingBottom: space.sm }]}>
      {bill || (live && bids.data) ? (
        <Section title="Pending Tickets">
          {bill ? (
            <PendingTicket
              place={bill.place.name ?? t("pay.pending.yourBill")}
              line={pendingLine(bill, now, skew)}
              amount={moneyLabel(bill.quote ? bill.quote.outsideCents : (bill.billCents ?? 0) + bill.tipCents, bill.currency)}
              onPress={() => onCode(bill.place.id ?? "")}
            />
          ) : null}
          {live && bids.data ? (
            <PendingTicket
              place={t("bids.pending")}
              line={t("bids.pendingLine", { pct: pctLabel(bonusBpsAt(live, bids.data.readAt, now)), time: clockLabel(Math.floor(secondsLeftAt(live, bids.data.readAt, now))) })}
              amount={moneyLabel(live.amount_cents, live.currency)}
              onPress={onBid}
            />
          ) : null}
        </Section>
      ) : null}
      <View style={styles.tiles}>
        <Tile compact={bidsOn} label="Buy Credits" line={t("pay.tile.prepay")} mark="%" color={colors.prepay} ink={colors.onPrepay} bubble={colors.ink} bubbleInk={colors.prepay} onPress={() => openList("prepay")} />
        <Tile compact={bidsOn} label={t("pay.payBill")} line={bill ? t("pay.tile.seeBill") : t("pay.tile.pay")} mark="QR" color={colors.payBill} ink={colors.onPayBill} bubble={colors.onPayBill} bubbleInk={colors.payBill} onPress={() => (bill ? onCode(bill.place.id ?? "") : openList("pay"))} />
        {bidsOn ? (
          <Tile compact label={t("bids.tile")} line={t("bids.tileLine")} mark="BID" color={colors.bid} ink={colors.onBid} bubble={colors.onBid} bubbleInk={colors.bid} onPress={onBid} />
        ) : null}
      </View>
      <PayMethodCard enabled={signedIn} focused={focused} onPress={onMethod} />
      <Section title={t("pay.wallet.title")}>
          {credits.data?.settling ? (
            <Text role="small" tone="muted" accessibilityLiveRegion="polite" style={styles.settling}>{t("pay.card.confirming")}</Text>
          ) : null}
          {credits.data?.credits.length ? (
            credits.data.credits.map((row) => (
              <CreditRow
                key={row.placeId}
                row={row}
                onOpen={() => onCard(row.placeId)}
                onGift={() => router.push({ pathname: "/wallet/place/[id]/send", params: { id: row.placeId } })}
              />
            ))
          ) : null}
          {credits.isError ? (
            <View style={styles.failed}>
              <Text role="label">{t("pay.wallet.creditsFailed")}</Text>
              <Text role="small" tone="muted">{t("pay.checkConnection")}</Text>
              <Pressable accessibilityRole="button" onPress={() => void credits.refetch()}>
                <Text role="label">{t("pay.checkoutRetry")}</Text>
              </Pressable>
            </View>
          ) : credits.isPending ? (
            <View style={[styles.box, styles.bone]} />
          ) : (
            // ONE ROW, NO "Find a place" (Pato, MESITA-6339: "find a place and add
            // loyalty card is wrong / Just leave one"): its explainer ends in Find a place.
            <BoxRow icon="plus" title="Add loyalty card" onPress={() => setAddCard(true)} />
          )}
      </Section>
      </ScrollView>
      <AddCardDialog open={addCard} onClose={() => setAddCard(false)} />
      <PlacesSheet
        door={door}
        open={open}
        at={location.location === undefined ? null : at}
        onClose={() => setOpen(false)}
        onPick={(id) => {
          setOpen(false);
          onPlace(id);
        }}
        onPay={(id) => {
          setOpen(false);
          onCode(id);
        }}
      />
    </View>
  );
}

/** One Loyalty Card (the web's PlaceActionRow): the photo, the name, the
 *  Available balance and what is still landing; the card opens its Loyalty
 *  Card, the black box beside it Send Gift. A place that left Mesita says to
 *  ask support and opens nothing. */
function CreditRow({ row, onOpen, onGift }: { row: Credit; onOpen: () => void; onGift: () => void }) {
  const t = useT();
  const amount = moneyLabel(row.availableCents, row.currency);
  const pending = row.pendingCents > 0 ? t("pay.row.pending", { amount: `+${moneyLabel(row.pendingCents, row.currency)}` }) : null;
  return (
    <View style={[styles.creditWrap, row.gone && styles.gone]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={row.gone ? `${row.name}. ${t("pay.row.askSupport")}` : `${row.name}, ${t("pay.code.inCredits", { amount })}${pending ? `, ${pending}` : ""}`}
        disabled={row.gone}
        onPress={onOpen}
        style={[styles.box, styles.creditRow]}
      >
        <PlacePhoto place={{ photo: row.photo }} size={32} />
        <View style={styles.creditName}>
          <Text role="strong" numberOfLines={1}>{row.name}</Text>
          {row.gone ? <Text role="small" tone="muted">{t("pay.row.askSupport")}</Text> : <Text role="numeric">{amount}</Text>}
          {pending ? <Text role="caption" tone="bonusInk">{pending}</Text> : null}
        </View>
        {row.gone ? null : <Icon strokeWidth={2} name="chevron-right" size={20} color={colors.muted} />}
      </Pressable>
      {/* THE GIFT BUTTON (MESITA-4520/5112, the web's PlaceActionRow
          giftHref): a black box, Send Gift's native page (MESITA-5428). */}
      {row.canGift ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t("pay.row.sendGift", { place: row.name })} onPress={onGift} style={styles.giftBox}>
          <Icon strokeWidth={2} name="gift" size={20} color={colors.onInk} />
          <Icon strokeWidth={2.25} name="chevron-right" size={16} color={colors.onInk} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** PAYMENT METHOD ON PAY (MESITA-6212, the web's PayMethodCard): the one
 *  way a purchase pays now (method.ts's defaultMethod, the answer Me ›
 *  Method and the buy screen give), or "Add payment method". The row
 *  opens Me › Method. Read again each time Pay comes to the front. */
function PayMethodCard({ enabled, focused, onPress }: { enabled: boolean; focused: boolean; onPress: () => void }) {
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
  const title = !way ? "Add payment method" : way.kind === "card" ? cardTitle(way.card) : way.kind === "apple_pay" ? "Apple Pay" : "Google Pay";
  const icon = !way ? "plus" : way.kind === "card" ? "card" : way.kind === "apple_pay" ? "apple" : "google";
  return (
    <Section title="Payment Method">
      {read.isPending ? (
        <View style={[styles.box, styles.bone]} />
      ) : (
        <BoxRow icon={icon} title={title} label={`Payment Method, ${title}`} onPress={onPress} />
      )}
    </Section>
  );
}

/** A Pending Tickets row: the open bill (MESITA-4823) or the live bid (MESITA-6543). A screen reader hears what it shows
 *  (MESITA-5994): the place, the state and its clock, and the amount. */
function PendingTicket({ place, line, amount, onPress }: { place: string; line: string; amount: string; onPress: () => void }) {
  const t = useT();
  return (
      <Pressable accessibilityRole="button" accessibilityLabel={t("pay.pending.rowLabel", { place, line, amount })} onPress={onPress} style={[styles.box, styles.pending]}>
        <View style={styles.creditName}>
          <Text role="label" numberOfLines={1}>{place}</Text>
          <Text role="small" tone="muted">{line}</Text>
          <Text role="numeric">{amount}</Text>
        </View>
        <Icon strokeWidth={2} name="chevron-right" size={20} color={colors.muted} />
      </Pressable>
  );
}

/** THE ONE WHITE BOX (MESITA-6339, the web's SECTION_CARD): a thin border,
 *  rounded 12, its title over a hairline, its rows 8 in and 8 apart. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text role="strong" style={styles.sectionTitle}>{title}</Text>
      <View style={styles.sectionRows}>{children}</View>
    </View>
  );
}

/** A row of a white box (the web's PAY_ROW in a bordered rounded-xl): a
 *  48×32 chip, the words and the arrow. */
function BoxRow({ icon, title, label, onPress }: { icon: IconName; title: string; label?: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label ?? title} onPress={onPress} style={({ pressed }) => [styles.box, pressed && pressedStyle]}>
      <View style={styles.chip}>
        <Icon strokeWidth={2.25} name={icon} size={16} />
      </View>
      <Text role="strong" numberOfLines={1} style={styles.creditName}>{title}</Text>
      <Icon strokeWidth={2} name="chevron-right" size={20} color={colors.muted} />
    </Pressable>
  );
}

/** A Pay tile. `compact`: three in a row once Bid Credits shows (MESITA-6543),
 *  the circle 64 instead of 96. */
function Tile({ label, line, mark, color, ink, bubble, bubbleInk, onPress, compact = false }: { label: string; line: string; mark: "%" | "QR" | "BID"; color: string; ink: string; bubble: string; bubbleInk: string; onPress: () => void; compact?: boolean }) {
  const icon = compact ? 32 : 48;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={[styles.tile, compact && styles.tileCompact, { backgroundColor: color }]}>
      <View style={[styles.bubble, compact && styles.bubbleCompact, { backgroundColor: bubble }]}>
        {mark === "QR" ? (
          <Icon strokeWidth={2.25} name="qr" size={icon} color={bubbleInk} />
        ) : mark === "BID" ? (
          <Icon strokeWidth={2.25} name="hand-coins" size={icon} color={bubbleInk} />
        ) : (
          <Text role="heading" style={[compact ? text["2xl"] : text["4xl"], { color: bubbleInk }]}>%</Text>
        )}
      </View>
      <Text role="strong" numberOfLines={1} style={{ color: ink }}>{label}</Text>
      <Text role="small" numberOfLines={1} style={{ color: ink }}>{line}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // The grey ground (MESITA-6339, the web's bg-background = --page).
  page: { flex: 1, backgroundColor: colors.page },
  // Home's band (MESITA-5210, HEADER_HEIGHT), as the web's PayHeader: full
  // width, 56 tall, white, the wordmark 16 in, the Tickets pill 40, a
  // hairline under it.
  head: { height: HEADER_HEIGHT, paddingLeft: space.lg, paddingRight: space.sm, flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: colors.paper, borderBottomWidth: 1, borderBottomColor: colors.border },
  tickets: { flexDirection: "row", alignItems: "center", gap: space.xs, backgroundColor: colors.fill, borderRadius: radius.lg, paddingHorizontal: space.md, height: HEADER_CONTROL },
  body: { flex: 1 },
  bodyContent: { paddingHorizontal: space.sm, paddingTop: space.sm, gap: space.sm },
  tiles: { flexDirection: "row", gap: space.sm },
  tile: { flex: 1, aspectRatio: 1, borderRadius: radius["2xl"], alignItems: "center", justifyContent: "center", gap: 8 },
  // Squares (Pato, 2026-11-29, MESITA-5191), the mark a bit smaller: 96/48
  // (MESITA-5207: "make circles a bit smaller ... just a bit"); 112/56 before.
  bubble: { width: 96, height: 96, borderRadius: 48, alignItems: "center", justifyContent: "center" },
  // Three tiles (MESITA-6543): less round space, a 64 circle.
  tileCompact: { aspectRatio: 0.85, gap: 6, paddingHorizontal: space.xs },
  bubbleCompact: { width: 64, height: 64, borderRadius: 32 },
  // THE WHITE BOX (MESITA-6339): Pending Tickets, Payment Method and Loyalty
  // Cards alike, the web's SECTION_CARD / SECTION_TITLE.
  section: { backgroundColor: colors.paper, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  sectionTitle: { paddingHorizontal: space.md, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  sectionRows: { padding: space.sm, gap: space.sm },
  // A row inside it: bordered, rounded 10, 56 tall (the web's h-14 rounded-xl border).
  box: { minHeight: 56, paddingHorizontal: space.md, flexDirection: "row", alignItems: "center", gap: space.md, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  bone: { backgroundColor: colors.bone },
  chip: { width: 48, height: 32, borderRadius: radius.md, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  pending: { paddingVertical: space.sm },
  // THE CARD AND ITS GIFT BOX, two boxes (web's PlaceActionRow, MESITA-4851):
  // the card flexes, the gift box a fixed 56.
  creditWrap: { flexDirection: "row", alignItems: "stretch", gap: space.xs },
  creditRow: { flex: 1, paddingVertical: space.xs },
  creditName: { flex: 1 },
  gone: { opacity: disabledOpacity },
  settling: { paddingHorizontal: space.xs },
  giftBox: { width: 56, minHeight: 56, borderRadius: radius.xl, backgroundColor: colors.ink, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 2 },
  failed: { padding: space.xs, gap: space.xs },
  signedOut: { flex: 1, backgroundColor: colors.paper, padding: space.xl, gap: space.md, justifyContent: "center" },
  signIn: { backgroundColor: colors.ink, borderRadius: radius.lg, minHeight: 48, alignItems: "center", justifyContent: "center" },
});
