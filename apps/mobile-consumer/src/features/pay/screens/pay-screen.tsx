import { useQuery } from "@tanstack/react-query";
import { useIsFocused, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { moneyLabel } from "@/generated/shared/lib/money";
import { HEADER_CONTROL, HEADER_HEIGHT } from "@/components/header";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { useActiveLocation } from "@/features/discovery";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space, text } from "@/theme";

import { listCredits, readPayCode } from "../api";
import { pendingLine } from "../open-bill";
import type { PayDoor } from "../places";
import { clockSkew, needsGuest } from "../visit";
import { PlacesSheet } from "./places-screen";

/** How often Pending Tickets reads the open bill while the Pay tab is in front. */
const OPEN_BILL_READ_MS = 10_000;

export function PayScreen({
  signedIn,
  onSignIn,
  onPlace,
  onCode,
  onTickets,
}: {
  signedIn: boolean;
  onSignIn: () => void;
  onPlace: (id: string) => void;
  onCode: (id: string) => void;
  onTickets: () => void;
}) {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const location = useActiveLocation();
  const at = location.location ? { lat: location.location.lat, lng: location.location.lng } : null;
  // The places are read by the sheet, one batch at a time, only while it is
  // open (MESITA-5323).
  const credits = useQuery({
    queryKey: ["pay-credits"],
    queryFn: ({ signal }) => listCredits(signal),
    enabled: signedIn,
  });
  const [open, setOpen] = useState(false);
  // The tile that opened the list: its title and order (MESITA-5207).
  const [door, setDoor] = useState<PayDoor>("pay");
  const openList = (d: PayDoor) => {
    setDoor(d);
    setOpen(true);
  };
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
      <View style={styles.credits}>
        <Text role="strong" tone="onInk" style={styles.creditsTitle}>Credits</Text>
        <ScrollView style={styles.creditList} contentContainerStyle={styles.creditContent}>
          {credits.data?.length ? (
            credits.data.map((row) => (
              <View key={row.placeId} style={styles.creditWrap}>
                <Pressable accessibilityRole="button" onPress={() => onCode(row.placeId)} style={styles.creditRow}>
                  <Text role="strong" numberOfLines={1} style={styles.creditName}>{row.name}</Text>
                  <Text role="numeric">{moneyLabel(row.spendableCents, row.currency)}</Text>
                </Pressable>
                {/* THE GIFT BUTTON (MESITA-4520/5112, the web's PlaceActionRow
                    giftHref): a black box, Send Gift's native page (MESITA-5428). */}
                {row.canGift ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("pay.row.sendGift", { place: row.name })}
                    onPress={() => router.push({ pathname: "/wallet/place/[id]/send", params: { id: row.placeId } })}
                    style={styles.giftBox}
                  >
                    <Icon strokeWidth={2} name="gift" size={20} color={colors.onInk} />
                    <Icon strokeWidth={2.25} name="chevron-right" size={16} color={colors.onInk} />
                  </Pressable>
                ) : null}
              </View>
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
