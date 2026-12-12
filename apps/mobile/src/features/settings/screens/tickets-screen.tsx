import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Fragment, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Icon, type IconName } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { BIDS_KEY, pctLabel, readBids, type Bid, type BidsRead } from "@/features/pay";
import { WALLET_KEY, walletQuery } from "@/features/wallet";
import { catalogStatus } from "@/lib/ticket-status";
import { moneyLabel } from "@/generated/shared/lib/money";
import { EdgeError } from "@/lib/edge";
import { useErrorCopy } from "@/lib/error-copy";
import { toast } from "@/lib/toast";
import { colors, pressedStyle, radius, space } from "@/theme";

import { GIFT_REFUSAL, takeBackGift } from "../gift";
import { giftTickets, listTicketsPage, paymentTickets, visitsWithPayments, voucherTickets, type GiftLine, type Ticket } from "../hub";
import { useT } from "@/lib/i18n/useT";

// Each tab wears the icon its empty state wears (the web's TICKET_TABS,
// MESITA-3900). VISITS · VOUCHERS · BIDS · GIFTS (Pato's mockup, 2026-12-09,
// MESITA-6543); Bids shows only while the `bids` flag is on.
const TABS = [
  { id: "visits", label: "Visits", icon: "receipt", empty: "tickets.empty.visits", line: "tickets.empty.visitsLine", action: "tickets.empty.visitsAction" },
  { id: "vouchers", label: "Vouchers", icon: "ticket", empty: "tickets.empty.vouchers", line: "tickets.empty.vouchersLine", action: "tickets.empty.vouchersAction" },
  { id: "bids", label: "Bids", icon: "hand-coins", empty: "tickets.empty.bids", line: "tickets.empty.bidsLine", action: "tickets.empty.bidsAction" },
  { id: "gifts", label: "Gifts", icon: "gift", empty: "tickets.empty.gifts", line: "tickets.empty.giftsLine", action: "tickets.empty.giftsAction" },
] as const satisfies readonly { id: string; label: string; icon: IconName; empty: string; line: string; action: string }[];

export type TicketsTab = (typeof TABS)[number]["id"];
type Tab = TicketsTab;


/** The tab a link names, else Visits. */
export function ticketsTab(value: unknown): Tab {
  return TABS.find((row) => row.id === value)?.id ?? "visits";
}


/** Visits, Vouchers, Bids and Gifts. */
export function TicketsScreen({
  onVisit,
  onReceipt,
  onPlace,
  onGift,
  onVoucher,
  onBid,
  onEmpty,
  initialTab = "visits",
}: {
  onVisit: (id: string) => void;
  /** A payment that paid no visit opens its receipt (MESITA-6292). */
  onReceipt: (paymentId: string) => void;
  /** A payment from before payments had ids: its place's Loyalty Card. */
  onPlace: (placeId: string) => void;
  onGift: (id: string) => void;
  onVoucher: (placeId: string, entryKey: string) => void;
  /** A bid's ticket (MESITA-6543). */
  onBid: (bidId: string) => void;
  onEmpty: (tab: Tab) => void;
  initialTab?: Tab;
}) {
  const t = useT();
  const [chosen, setTab] = useState<Tab>(initialTab);
  // A new ?tab link reaching a Tickets screen already open moves it to that
  // tab (adjusted during render, never in an effect).
  const [linked, setLinked] = useState<Tab>(initialTab);
  if (linked !== initialTab) {
    setLinked(initialTab);
    setTab(initialTab);
  }
  // Every visit, a page at a time (MESITA-5989): the server sends 50 and
  // says when more exist; Load more asks for the ones before the oldest held.
  const visits = useInfiniteQuery({
    queryKey: ["tickets", "pages"],
    queryFn: ({ signal, pageParam }) => listTicketsPage(pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next,
  });
  // Vouchers, Gifts and the payments on Visits: the one wallet read, each
  // through its own select.
  const vouchers = useQuery(walletQuery(voucherTickets));
  const gifts = useQuery(walletQuery(giftTickets));
  const payments = useQuery(walletQuery(paymentTickets));
  // The guest's bids (MESITA-6543): null while the `bids` flag is off, and
  // then no Bids tab.
  const bids = useQuery({ queryKey: [...BIDS_KEY, null, null], queryFn: ({ signal }) => readBids(null, signal) });
  const bidsOn = !!bids.data;
  // A ?tab=bids link while the flag is off (the read answered null) opens
  // Visits: the Bids tab is not on the bar then.
  const tab: Tab = chosen === "bids" && bids.isSuccess && !bids.data ? "visits" : chosen;
  // ONE MEAL, ONE TICKET (the web's MeLists, MESITA-6292): a payment that
  // paid a visit is written on it; every other payment is a row beside them.
  // While older visits are unread, nothing older than the oldest held shows.
  const pages = visits.data?.pages ?? [];
  const cutoff = visits.hasNextPage ? (pages.at(-1)?.next ?? null) : null;
  const visitRows = visitsWithPayments(pages.flatMap((page) => page.tickets), payments.data ?? [], cutoff);
  // Visits waits for the wallet too, so its payments never pop in late; a
  // failed wallet read still shows the visits, with a line saying so.
  const visitsReady = visits.isSuccess && !payments.isPending;
  const query = tab === "visits" ? visits : tab === "vouchers" ? vouchers : tab === "bids" ? bids : gifts;
  const ready = tab === "visits" ? visitsReady : query.isSuccess;
  const rows = tab === "visits" ? visitRows : tab === "vouchers" ? (vouchers.data ?? []) : tab === "bids" ? (bids.data?.bids ?? []) : (gifts.data ?? []);
  const copy = useErrorCopy(query.error);
  const emptyTab = TABS.find((row) => row.id === tab);
  const openVisitRow = (row: Ticket) => {
    if (row.kind === "visit") onVisit(row.id);
    else if (row.paymentId) onReceipt(row.paymentId);
    else if (row.placeId) onPlace(row.placeId);
  };
  return (
    <View style={styles.fill}>
      <TopMenu tab={tab} onPick={setTab} bids={bidsOn} />
      {query.isPending || (tab === "visits" && visits.isSuccess && !visitsReady) ? <Skeleton style={styles.fill} /> : null}
      {query.isError ? <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} /> : null}
      {ready && rows.length === 0 && emptyTab ? (
        // Liked's empty page (MESITA-6344), with the tab's one way to fill it.
        <EmptyState
          icon={emptyTab.icon}
          title={t(emptyTab.empty)}
          message={t(emptyTab.line)}
          action={{ label: t(emptyTab.action), onPress: () => onEmpty(tab) }}
        />
      ) : null}
      {tab === "visits" && visitsReady && visitRows.length > 0 ? (
        <ScrollView>
          {payments.isError ? <Text role="caption" tone="muted" style={styles.note}>{t("tickets.paymentsFailed")}</Text> : null}
          <View>
            {visitRows.map((row, i) => (
              <Fragment key={row.id}>
                <Pressable accessibilityRole="button" onPress={() => openVisitRow(row)} style={styles.visit}>
                  {row.photo ? <Image source={row.photo} style={styles.photo} contentFit="cover" /> : <View style={styles.photo} />}
                  <View style={styles.words}>
                    <Text role="label">{row.place}</Text>
                    {row.headline ? <Text role="body">{row.headline}</Text> : null}
                    {row.line ? <Text role="small" tone="muted">{row.line}</Text> : null}
                  </View>
                  {/* ONE STATUS BOX AT THE RIGHT ON EVERY TICKET (MESITA-5279). */}
                  <StatusBox status={row.state} />
                </Pressable>
              </Fragment>
            ))}
          </View>
          {visits.hasNextPage ? (
            <View style={styles.morePad}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ busy: visits.isFetchingNextPage }}
              disabled={visits.isFetchingNextPage}
              onPress={() => void visits.fetchNextPage()}
              style={({ pressed }) => [styles.more, pressed && pressedStyle]}
            >
              <Text role="label">{t(visits.isFetchingNextPage ? "tickets.loadingMore" : "tickets.loadMore")}</Text>
            </Pressable>
            </View>
          ) : null}
        </ScrollView>
      ) : null}
      {tab === "bids" && bids.data && bids.data.bids.length > 0 ? (
        <ScrollView>
          <View>
            {bids.data.bids.map((row) => (
              <BidRow key={row.id} bid={row} read={bids.data as BidsRead} onOpen={() => onBid(row.id)} />
            ))}
          </View>
        </ScrollView>
      ) : null}
      {tab === "gifts" && gifts.isSuccess && gifts.data.length > 0 ? (
        <ScrollView>
          <View>
            {gifts.data.map((row, i) => (
              <Fragment key={row.id}>
                <GiftRow row={row} onOpen={() => onGift(row.id)} />
              </Fragment>
            ))}
          </View>
        </ScrollView>
      ) : null}
      {tab === "vouchers" && vouchers.isSuccess && vouchers.data.length > 0 ? (
        <ScrollView>
          <View>
            {vouchers.data.map((row, i) => (
              <Fragment key={row.id}>
                <Pressable
                  accessibilityRole="button"
                  // A purchase with no credit yet has no entry (MESITA-6776): its place.
                  onPress={() => (row.entryKey ? onVoucher(row.placeId, row.entryKey) : onPlace(row.placeId))}
                  style={styles.visit}
                >
                  <View style={styles.words}>
                    <Text role="label">{row.place}</Text>
                    <Text role="small" tone="muted">{row.line}</Text>
                  </View>
                  <StatusBox status={row.state} />
                </Pressable>
              </Fragment>
            ))}
          </View>
        </ScrollView>
      ) : null}
    </View>
  );
}

/** THE WEB'S ONE TOP MENU (MeLists' TopMenu, MESITA-4906): a grey rounded
 *  bar of equal tabs on a white strip, the chosen one black, each with its
 *  icon. Bookings keeps the shared SegmentedBar. */
function TopMenu({ tab, onPick, bids }: { tab: Tab; onPick: (tab: Tab) => void; bids: boolean }) {
  return (
    <View style={styles.strip}>
      <View style={styles.menu} accessibilityRole="tablist">
        {TABS.filter((row) => row.id !== "bids" || bids).map((row) => {
          const on = row.id === tab;
          return (
            <Pressable
              key={row.id}
              accessibilityRole="tab"
              accessibilityLabel={row.label}
              accessibilityState={{ selected: on }}
              onPress={() => onPick(row.id)}
              style={({ pressed }) => [styles.tab, on && styles.tabOn, pressed && pressedStyle]}
            >
              <Icon name={row.icon} size={16} strokeWidth={2.25} color={on ? colors.onInk : colors.muted} />
              <Text role="strong" tone={on ? "onInk" : "muted"} numberOfLines={1}>{row.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** One bid (MESITA-6543): the place it went to (the winner once won), the
 *  amount and the bonus or credit, and its one status box. */
function BidRow({ bid, read, onOpen }: { bid: Bid; read: BidsRead; onOpen: () => void }) {
  const t = useT();
  const name = (id: string | null | undefined) => (id ? read.names[id]?.name : null) ?? t("bids.ticket.aPlace");
  const won = bid.status === "paid_bonus_pending" || bid.status === "completed";
  const place = won ? name(bid.accepted_place_id) : bid.place_ids.length === 1 ? name(bid.place_ids[0]) : t("bids.placeCount", { count: bid.place_ids.length });
  const amount = moneyLabel(bid.amount_cents, bid.currency);
  const line =
    bid.status === "live"
      ? t("bids.ticket.rowLive", { amount, pct: pctLabel(bid.bonus_bps) })
      : won
        ? t("bids.ticket.rowWon", { amount, credit: moneyLabel(bid.credit_cents, bid.currency) })
        : t("bids.ticket.rowEnded", { amount });
  return (
    <Pressable accessibilityRole="button" onPress={onOpen} style={styles.visit}>
      <View style={styles.words}>
        <Text role="label" numberOfLines={1}>{place}</Text>
        <Text role="small" tone="muted">{line}</Text>
      </View>
      {bid.status ? <StatusBox status={catalogStatus("bid", bid.status)} /> : null}
    </Pressable>
  );
}

/** One gift (the web's GiftTicketRow): the place, who it is with, the
 *  signed amount and its status; a waiting gift the guest sent keeps its
 *  Take back pill under them (MESITA-4324). The pill is the row's sibling,
 *  never inside its button. */
function GiftRow({ row, onOpen }: { row: GiftLine; onOpen: () => void }) {
  const t = useT();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const takeBack = () => {
    Alert.alert(t("tickets.gift.takeBackAmount", { amount: row.amount }), t("tickets.gift.takeBackBody", { place: row.place }), [
      { text: "Keep it open", style: "cancel" },
      {
        text: "Take it back",
        onPress: () => {
          setBusy(true);
          void takeBackGift(row.id)
            .then((back) => toast(t("pay.send.backInBalance", { amount: moneyLabel(back.amountCents, back.currency) })))
            .catch((err: unknown) => {
              const code = err instanceof EdgeError ? err.code : "";
              toast(t(GIFT_REFUSAL[code] ?? "pay.send.takeBackFailed"));
            })
            .finally(() => {
              setBusy(false);
              void client.invalidateQueries({ queryKey: WALLET_KEY });
            });
        },
      },
    ]);
  };
  return (
    <View style={styles.visit}>
      <Pressable accessibilityRole="button" onPress={onOpen} style={({ pressed }) => [styles.giftOpen, pressed && pressedStyle]}>
        <View style={styles.words}>
          <Text role="label">{row.place}</Text>
          <Text role="small" tone="muted">{row.line}</Text>
        </View>
      </Pressable>
      <View style={styles.giftSide}>
        <Text role="label">{row.amount}</Text>
        <StatusBox status={row.state} />
        {row.takeBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Take back ${row.amount}`}
            accessibilityState={{ busy }}
            disabled={busy}
            onPress={takeBack}
            style={({ pressed }) => [styles.pill, pressed && pressedStyle]}
          >
            <Text role="caption">Take back</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // White, as every web Me page was (MESITA-4000).
  fill: { flex: 1, backgroundColor: colors.paper },
  strip: { paddingTop: space.md, paddingHorizontal: space.md, paddingBottom: space.md, backgroundColor: colors.paper, borderBottomWidth: 1, borderBottomColor: colors.border },
  menu: { flexDirection: "row", gap: space.xs, padding: space.xs, borderRadius: radius["2xl"], backgroundColor: colors.fill },
  tab: { flex: 1, height: 44, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", paddingHorizontal: space.xs, borderRadius: radius.xl },
  tabOn: { backgroundColor: colors.ink },
  note: { marginHorizontal: 20, marginTop: space.md },
  // EDGE TO EDGE (the web's FLUSH_ROWS, MESITA-4595): no box, a hairline
  // under each ticket.
  visit: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  photo: { width: 48, height: 48, borderRadius: radius.xl, backgroundColor: colors.fill },
  words: { flex: 1, gap: 2 },
  morePad: { paddingHorizontal: 20, paddingTop: space.lg, paddingBottom: space.xl },
  more: { height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  giftOpen: { flex: 1, minHeight: 44, justifyContent: "center" },
  giftSide: { alignItems: "flex-end", gap: space.xs },
  pill: { minHeight: 32, paddingHorizontal: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center" },
});
