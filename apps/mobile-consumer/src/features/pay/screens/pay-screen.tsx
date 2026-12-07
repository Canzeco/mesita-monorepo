import { useQuery } from "@tanstack/react-query";
import { useIsFocused, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { moneyLabel } from "@/generated/shared/lib/money";
import { HEADER_CONTROL, HEADER_HEIGHT } from "@/components/header";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { useActiveLocation } from "@/features/discovery";
import { SETTLING_READ_MS, walletQuery } from "@/features/wallet";
import { env } from "@/lib/env";
import { useT } from "@/lib/i18n/useT";
import { colors, disabledOpacity, radius, space, text } from "@/theme";

import { payWalletFrom, readPayCode, readPayMethod, type Credit } from "../api";
import { LAST_CARD_KEY, readLastCard } from "../last-card";
import { cardTitle, defaultMethod, phoneHasWallet } from "../method";
import { pendingLine } from "../open-bill";
import { walletReady } from "../wallet-sheet";
import type { PayDoor } from "../places";
import { clockSkew, needsGuest } from "../visit";
import { PlacePhoto } from "./photo";
import { PlacesSheet } from "./places-screen";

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
  const skew = openBill.data ? (clockSkew(openBill.data.serverTime, openBill.data.readAt) ?? 0) : 0;
  useEffect(() => {
    if (!bill) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [bill]);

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
      {bill ? (
        <PendingTicket
          place={bill.place.name ?? t("pay.pending.yourBill")}
          line={pendingLine(bill, now, skew)}
          amount={moneyLabel(bill.quote ? bill.quote.outsideCents : (bill.billCents ?? 0) + bill.tipCents, bill.currency)}
          onPress={() => onCode(bill.place.id ?? "")}
        />
      ) : null}
      <View style={styles.tiles}>
        <Tile label="Buy Credits" line={t("pay.tile.prepay")} mark="%" color={colors.prepay} ink={colors.onPrepay} bubble={colors.paper} bubbleInk={colors.prepay} onPress={() => openList("prepay")} />
        <Tile label={t("pay.payBill")} line={bill ? t("pay.tile.seeBill") : t("pay.tile.pay")} mark="QR" color={colors.payBill} ink={colors.onPayBill} bubble={colors.ink} bubbleInk={colors.onInk} onPress={() => (bill ? onCode(bill.place.id ?? "") : openList("pay"))} />
      </View>
      <PayMethodCard enabled={signedIn} focused={focused} onPress={onMethod} />
      <View style={styles.credits}>
        <Text role="strong" tone="onInk" style={styles.creditsTitle}>Loyalty Cards</Text>
        <ScrollView style={styles.creditList} contentContainerStyle={styles.creditContent}>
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
          ) : credits.isError ? null : (
            <Pressable accessibilityRole="button" onPress={() => openList("prepay")}>
              <Text role="label" tone="onInk" style={styles.empty}>Find a place</Text>
            </Pressable>
          )}
          {credits.isError ? (
            <View style={styles.failed}>
              <Text role="label">{t("pay.wallet.creditsFailed")}</Text>
              <Text role="small" tone="muted">{t("pay.checkConnection")}</Text>
              <Pressable accessibilityRole="button" onPress={() => void credits.refetch()}>
                <Text role="label">{t("pay.checkoutRetry")}</Text>
              </Pressable>
            </View>
          ) : credits.isPending ? null : (
            <Pressable accessibilityRole="button" onPress={() => setAddCard(true)} style={styles.creditRow}>
              <Text role="strong">Add Loyalty Card</Text>
            </Pressable>
          )}
        </ScrollView>
      </View>
      <AddCard open={addCard} onClose={() => setAddCard(false)} onFind={() => { setAddCard(false); router.push("/search"); }} />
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
        style={styles.creditRow}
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
 *  Method and the buy screen give), or "Add a payment method". The row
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
  const title = !way ? "Add a payment method" : way.kind === "card" ? cardTitle(way.card) : way.kind === "apple_pay" ? "Apple Pay" : "Google Pay";
  const icon = !way ? "plus" : way.kind === "card" ? "card" : way.kind === "apple_pay" ? "apple" : "google";
  return (
    <View style={styles.method}>
      <Text role="strong" style={styles.methodTitle}>Payment Method</Text>
      {read.isPending ? (
        <View style={[styles.methodRow, styles.methodBone]} />
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel={`Payment Method, ${title}`} onPress={onPress} style={styles.methodRow}>
          <View style={styles.methodChip}>
            <Icon strokeWidth={2.25} name={icon} size={16} />
          </View>
          <Text role="strong" numberOfLines={1} style={styles.creditName}>{title}</Text>
          <Icon strokeWidth={2} name="chevron-right" size={20} color={colors.muted} />
        </Pressable>
      )}
    </View>
  );
}

function AddCard({ open, onClose, onFind }: { open: boolean; onClose: () => void; onFind: () => void }) {
  const t = useT();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.scrim}>
        <View style={styles.dialog}>
          <Text role="strong">{t("pay.addCard.title")}</Text>
          <Text role="small" tone="muted">{t("pay.addCard.line")}</Text>
          <Text role="label">{t("pay.home.buyAtPlace")}</Text>
          <Text role="small" tone="muted">{t("pay.home.buyLine")}</Text>
          <Text role="label">{t("pay.home.getGift")}</Text>
          <Text role="small" tone="muted">{t("pay.addCard.giftLine")}</Text>
          <Pressable accessibilityRole="button" onPress={onFind} style={styles.find}>
            <Text role="label" tone="onInk">Find a place</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.close}>
            <Text role="label" tone="muted">Close</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/** The open bill's row (MESITA-4823). A screen reader hears what it shows
 *  (MESITA-5994): the place, the state and its clock, and the amount. */
function PendingTicket({ place, line, amount, onPress }: { place: string; line: string; amount: string; onPress: () => void }) {
  const t = useT();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t("pay.pending.rowLabel", { place, line, amount })} onPress={onPress} style={styles.pending}>
      <Text role="strong">Pending Tickets</Text>
      <Text role="label" numberOfLines={1}>{place}</Text>
      <Text role="small" tone="muted">{line}</Text>
      <Text role="numeric">{amount}</Text>
    </Pressable>
  );
}

function Tile({ label, line, mark, color, ink, bubble, bubbleInk, onPress }: { label: string; line: string; mark: string; color: string; ink: string; bubble: string; bubbleInk: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={[styles.tile, { backgroundColor: color }]}>
      <View style={[styles.bubble, { backgroundColor: bubble }]}>
        {mark === "QR" ? <Icon strokeWidth={2.25} name="qr" size={48} color={bubbleInk} /> : <Text role="heading" style={[text["4xl"], { color: bubbleInk }]}>%</Text>}
      </View>
      <Text role="strong" style={{ color: ink }}>{label}</Text>
      <Text role="small" style={{ color: ink }}>{line}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper, paddingHorizontal: space.sm },
  // Home's band (MESITA-5210, HEADER_HEIGHT), as the web's PayHeader: full
  // width, 56 tall, the wordmark 16 in, the Tickets pill 40, a hairline under
  // it. It was as tall as its content, inside the page's 8pt padding.
  head: { height: HEADER_HEIGHT, marginHorizontal: -space.sm, marginBottom: space.sm, paddingLeft: space.lg, paddingRight: space.sm, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: colors.border },
  tickets: { flexDirection: "row", alignItems: "center", gap: space.xs, backgroundColor: colors.fill, borderRadius: radius.lg, paddingHorizontal: space.md, height: HEADER_CONTROL },
  pending: { backgroundColor: colors.paper, borderRadius: radius.xl, padding: space.md, gap: 2, marginTop: space.sm },
  tiles: { flexDirection: "row", gap: space.sm },
  tile: { flex: 1, aspectRatio: 1, borderRadius: radius["2xl"], alignItems: "center", justifyContent: "center", gap: 8 },
  // Squares (Pato, 2026-11-29, MESITA-5191), the mark a bit smaller: 96/48
  // (MESITA-5207: "make circles a bit smaller ... just a bit"); 112/56 before.
  bubble: { width: 96, height: 96, borderRadius: 48, alignItems: "center", justifyContent: "center" },
  credits: { flex: 1, marginVertical: space.sm, backgroundColor: colors.ink, borderRadius: radius["2xl"], padding: 6 },
  creditsTitle: { textAlign: "center", paddingVertical: space.md },
  creditList: { flex: 1, backgroundColor: colors.paper, borderRadius: radius.xl },
  creditContent: { paddingVertical: space.xs },
  // THE CARD AND ITS GIFT BOX, two boxes (web's PlaceActionRow, MESITA-4851):
  // the card flexes, the gift box a fixed 56.
  creditWrap: { flexDirection: "row", alignItems: "stretch", gap: space.xs, paddingHorizontal: space.xs, paddingVertical: 2 },
  creditRow: { flex: 1, minHeight: 56, paddingHorizontal: space.sm, flexDirection: "row", alignItems: "center", gap: space.md },
  gone: { opacity: disabledOpacity },
  settling: { paddingHorizontal: space.md, paddingVertical: space.sm },
  // The Payment Method card (MESITA-6263): a white card, its row a bordered box 8 in.
  method: { backgroundColor: colors.paper, borderRadius: radius.xl, marginTop: space.sm, borderWidth: 1, borderColor: colors.border },
  methodTitle: { paddingHorizontal: space.md, paddingTop: space.md },
  methodRow: { margin: space.sm, minHeight: 56, paddingHorizontal: space.sm, flexDirection: "row", alignItems: "center", gap: space.md, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  methodBone: { backgroundColor: colors.bone },
  methodChip: { width: 48, height: 32, borderRadius: radius.md, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  creditName: { flex: 1 },
  giftBox: { width: 56, minHeight: 56, borderRadius: radius.xl, backgroundColor: colors.ink, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 2 },
  failed: { padding: space.md, gap: space.xs },
  scrim: { flex: 1, backgroundColor: colors.scrim, justifyContent: "center", padding: space.lg },
  dialog: { backgroundColor: colors.paper, borderRadius: radius["2xl"], padding: space.lg, gap: space.sm },
  find: { minHeight: 44, borderRadius: radius.xl, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  close: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  empty: { padding: space.lg },
  signedOut: { flex: 1, backgroundColor: colors.paper, padding: space.xl, gap: space.md, justifyContent: "center" },
  signIn: { backgroundColor: colors.ink, borderRadius: radius.lg, minHeight: 48, alignItems: "center", justifyContent: "center" },
});
