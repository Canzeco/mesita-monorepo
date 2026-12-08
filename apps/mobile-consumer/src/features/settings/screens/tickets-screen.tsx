import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Fragment, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { SegmentedBar } from "@/components/segmented-bar";
import { Skeleton } from "@/components/skeleton";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { WALLET_KEY, walletQuery } from "@/features/wallet";
import { moneyLabel } from "@/generated/shared/lib/money";
import { EdgeError } from "@/lib/edge";
import { useErrorCopy } from "@/lib/error-copy";
import { toast } from "@/lib/toast";
import { colors, pressedStyle, radius, space } from "@/theme";

import { GIFT_REFUSAL, takeBackGift } from "../gift";
import { giftTickets, listTicketsPage, paymentTickets, visitsWithPayments, voucherTickets, type GiftLine, type Ticket } from "../hub";
import { useT } from "@/lib/i18n/useT";

const TABS = [
  { id: "vouchers", label: "Vouchers", icon: "ticket", empty: "tickets.empty.vouchers", line: "tickets.empty.vouchersLine", action: "tickets.empty.vouchersAction" },
  { id: "visits", label: "Visits", icon: "receipt", empty: "tickets.empty.visits", line: "tickets.empty.visitsLine", action: "tickets.empty.visitsAction" },
  { id: "gifts", label: "Gifts", icon: "gift", empty: "tickets.empty.gifts", line: "tickets.empty.giftsLine", action: "tickets.empty.giftsAction" },
] as const;

export type TicketsTab = (typeof TABS)[number]["id"];
type Tab = TicketsTab;

/** TABS, shaped for the shared SegmentedBar (its `key`, not `id`). */
const TAB_SEGMENTS = TABS.map((row) => ({ key: row.id, label: row.label }));

/** The tab a link names, else Visits. */
export function ticketsTab(value: unknown): Tab {
  return TABS.find((row) => row.id === value)?.id ?? "visits";
}


/** Visits, Vouchers, and Gifts, the web Tickets tabs. */
export function TicketsScreen({
  onVisit,
  onReceipt,
  onPlace,
  onGift,
  onVoucher,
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
  onEmpty: (tab: Tab) => void;
  initialTab?: Tab;
}) {
  const t = useT();
  const [tab, setTab] = useState<Tab>(initialTab);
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
  // ONE MEAL, ONE TICKET (the web's MeLists, MESITA-6292): a payment that
  // paid a visit is written on it; every other payment is a row beside them.
  // While older visits are unread, nothing older than the oldest held shows.
  const pages = visits.data?.pages ?? [];
  const cutoff = visits.hasNextPage ? (pages.at(-1)?.next ?? null) : null;
  const visitRows = visitsWithPayments(pages.flatMap((page) => page.tickets), payments.data ?? [], cutoff);
  // Visits waits for the wallet too, so its payments never pop in late; a
  // failed wallet read still shows the visits, with a line saying so.
  const visitsReady = visits.isSuccess && !payments.isPending;
  const query = tab === "visits" ? visits : tab === "vouchers" ? vouchers : gifts;
  const ready = tab === "visits" ? visitsReady : query.isSuccess;
  const rows = tab === "visits" ? visitRows : tab === "vouchers" ? (vouchers.data ?? []) : (gifts.data ?? []);
  const copy = useErrorCopy(query.error);
  const emptyTab = TABS.find((row) => row.id === tab);
  const openVisitRow = (row: Ticket) => {
    if (row.kind === "visit") onVisit(row.id);
    else if (row.paymentId) onReceipt(row.paymentId);
    else if (row.placeId) onPlace(row.placeId);
  };
  return (
    <View style={styles.fill}>
      <SegmentedBar segments={TAB_SEGMENTS} value={tab} onPick={setTab} />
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
        <ScrollView contentContainerStyle={styles.page}>
          {payments.isError ? <Text role="small" tone="muted">{t("tickets.paymentsFailed")}</Text> : null}
          <View style={styles.card}>
            {visitRows.map((row, i) => (
              <Fragment key={row.id}>
                {i > 0 ? <View style={styles.divider} /> : null}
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
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ busy: visits.isFetchingNextPage }}
              disabled={visits.isFetchingNextPage}
              onPress={() => void visits.fetchNextPage()}
              style={styles.more}
            >
              <Text role="label">{t(visits.isFetchingNextPage ? "tickets.loadingMore" : "tickets.loadMore")}</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      ) : null}
      {tab === "gifts" && gifts.isSuccess && gifts.data.length > 0 ? (
        <ScrollView contentContainerStyle={styles.page}>
          <View style={styles.card}>
            {gifts.data.map((row, i) => (
              <Fragment key={row.id}>
                {i > 0 ? <View style={styles.divider} /> : null}
                <GiftRow row={row} onOpen={() => onGift(row.id)} />
              </Fragment>
            ))}
          </View>
        </ScrollView>
      ) : null}
      {tab === "vouchers" && vouchers.isSuccess && vouchers.data.length > 0 ? (
        <ScrollView contentContainerStyle={styles.page}>
          <View style={styles.card}>
            {vouchers.data.map((row, i) => (
              <Fragment key={row.id}>
                {i > 0 ? <View style={styles.divider} /> : null}
                <Pressable accessibilityRole="button" onPress={() => onVoucher(row.placeId, row.entryKey)} style={styles.visit}>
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
  fill: { flex: 1, backgroundColor: colors.page },
  page: { padding: space.lg, gap: space.md },
  // One white card of rows, split by a hairline — "the way a bank lists its
  // movements" (web's ActivityRow, MESITA-3770: never a loose list).
  card: { backgroundColor: colors.paper, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  divider: { height: 1, backgroundColor: colors.border, opacity: 0.6 },
  visit: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  photo: { width: 48, height: 48, borderRadius: radius.xl, backgroundColor: colors.fill },
  words: { flex: 1, gap: 2 },
  more: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  giftOpen: { flex: 1, minHeight: 44, justifyContent: "center" },
  giftSide: { alignItems: "flex-end", gap: space.xs },
  pill: { minHeight: 32, paddingHorizontal: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center" },
});
