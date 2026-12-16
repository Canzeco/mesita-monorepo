import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useRef, useState, type ComponentRef } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import type { IconName } from "@/components/icon";
import { TaskHeader } from "@/components/task-header";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { BIDS_KEY, readBids, type Bid } from "@/features/pay";
import { walletQuery } from "@/features/wallet";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import { TicketList } from "../components/ticket-list";
import { giftTickets, listTicketsPage, paymentTickets, visitsWithPayments, voucherTickets, type GiftLine, type Ticket, type WalletLine } from "../hub";
import { refundTickets, type Refund } from "../refund";
import { bidTicketRows, giftTicketRows, inOrder, refundTicketRows, visitTicketRows, voucherTicketRows, type TicketRow } from "../ticket-rows";

// VOUCHERS · BIDS · VISITS · REFUNDS · GIFTS (Pato, 2026-12-14, MESITA-6959: no
// All, and Reservations is Me's own page): Vouchers opens first; Bids shows only
// while the `bids` flag is on, Refunds only to a guest who has one
// (MESITA-7131).
// Each filter wears its icon on its empty page.
const TABS = [
  { id: "vouchers", label: "Vouchers", icon: "percent", empty: "tickets.empty.vouchers", line: "tickets.empty.vouchersLine", action: "tickets.empty.vouchersAction" },
  { id: "bids", label: "Bids", icon: "gavel", empty: "tickets.empty.bids", line: "tickets.empty.bidsLine", action: "tickets.empty.bidsAction" },
  { id: "visits", label: "Visits", icon: "receipt", empty: "tickets.empty.visits", line: "tickets.empty.visitsLine", action: "tickets.empty.visitsAction" },
  { id: "refunds", label: "Refunds", icon: "rotate-ccw", empty: null, line: null, action: null },
  { id: "gifts", label: "Gifts", icon: "gift", empty: "tickets.empty.gifts", line: "tickets.empty.giftsLine", action: "tickets.empty.giftsAction" },
] as const satisfies readonly { id: string; label: string; icon: IconName; empty: string | null; line: string | null; action: string | null }[];

export type TicketsTab = (typeof TABS)[number]["id"];
type Tab = TicketsTab;

/** The tab a link names, else Vouchers. */
export function ticketsTab(value: unknown): Tab {
  return TABS.find((row) => row.id === value)?.id ?? "vouchers";
}

/** The guest's tickets, one kind at a time. */
export function TicketsScreen({
  onVisit,
  onReceipt,
  onPlace,
  onGift,
  onVoucher,
  onBid,
  onRefund,
  onEmpty,
  initialTab = "vouchers",
}: {
  onVisit: (id: string) => void;
  /** A payment that paid no visit opens its receipt (MESITA-6292). */
  onReceipt: (paymentId: string) => void;
  /** A payment from before payments had ids: its place's credits page. */
  onPlace: (placeId: string) => void;
  onGift: (id: string) => void;
  onVoucher: (placeId: string, entryKey: string) => void;
  /** A bid's ticket (MESITA-6543). */
  onBid: (bidId: string) => void;
  onRefund: (id: string) => void;
  onEmpty: (tab: Tab) => void;
  initialTab?: Tab;
}) {
  const t = useT();
  const router = useRouter();
  const [chosen, setTab] = useState<Tab>(initialTab);
  const filters = useRef<ComponentRef<typeof ScrollView>>(null);
  const firstX = useRef(0);
  // After the pills are measured, so the last one can come fully into view.
  const showFirst = () => requestAnimationFrame(() => filters.current?.scrollTo({ x: firstX.current, animated: false }));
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
  const refunds = useQuery(walletQuery(refundTickets));
  const payments = useQuery(walletQuery(paymentTickets));
  // The guest's bids (MESITA-6543): null while the `bids` flag is off, and
  // then no Bids tab.
  const bids = useQuery({ queryKey: [...BIDS_KEY, null, null], queryFn: ({ signal }) => readBids(null, signal) });
  const bidsOn = !!bids.data;
  // A ?tab=bids link while the flag is off (the read answered null) opens
  // Vouchers: the Bids tab is not on the bar then. Refunds too, with none.
  const gone = (chosen === "bids" && bids.isSuccess && !bids.data) || (chosen === "refunds" && refunds.isSuccess && refunds.data.length === 0);
  const tab: Tab = gone ? "vouchers" : chosen;
  // ONE MEAL, ONE TICKET (MESITA-6292): a payment that paid a visit is
  // written on it; every other payment is a row beside them.
  const pages = visits.data?.pages ?? [];
  const cutoff = visits.hasNextPage ? (pages.at(-1)?.next ?? null) : null;
  const visitRows = visitTicketRows(visitsWithPayments(pages.flatMap((page) => page.tickets), payments.data ?? [], cutoff));
  const lists = {
    visits: visitRows,
    vouchers: voucherTicketRows(vouchers.data ?? []),
    bids: bids.data ? bidTicketRows(bids.data) : [],
    refunds: refundTicketRows(refunds.data ?? []),
    gifts: giftTicketRows(gifts.data ?? []),
  };
  const rows = inOrder(lists[tab]);
  // What this tab is made of. It waits for all of them, so no row pops in
  // late; it fails only when every one of them failed, else it shows what it
  // has and says some are missing.
  const parts = { visits: [visits, payments], vouchers: [vouchers], bids: [bids], refunds: [refunds], gifts: [gifts] }[tab];
  const pending = parts.some((q) => q.isPending);
  const failed = parts.filter((q) => q.isError);
  const broken = !pending && (failed.length === parts.length || parts[0].isError);
  const copy = useErrorCopy(failed[0]?.error ?? null);
  const retry = () => failed.forEach((q) => void q.refetch());
  const more = tab === "visits" && visits.hasNextPage;
  const emptyTab = TABS.find((row) => row.id === tab);
  const open = (row: TicketRow) => {
    if (row.kind === "gifts") return onGift((row.from as GiftLine).id);
    if (row.kind === "refunds") return onRefund((row.from as Refund).id);
    if (row.kind === "bids") return onBid((row.from as Bid).id);
    if (row.kind === "vouchers") {
      const voucher = row.from as WalletLine;
      return onVoucher(voucher.placeId, voucher.entryKey);
    }
    const visit = row.from as Ticket;
    if (visit.kind === "visit") onVisit(visit.id);
    else if (visit.paymentId) onReceipt(visit.paymentId);
    else if (visit.placeId) onPlace(visit.placeId);
  };
  return (
    <View style={styles.fill}>
      <TaskHeader title="Tickets" back={() => (router.canGoBack() ? router.back() : router.replace("/me"))} />
      <View>
        <ScrollView ref={filters} onContentSizeChange={showFirst} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} accessibilityRole="tablist">
          {TABS.filter((row) => (row.id === "bids" ? bidsOn : row.id !== "refunds" || (refunds.data?.length ?? 0) > 0)).map((row) => {
            const on = row.id === tab;
            return (
              <Pressable
                key={row.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => setTab(row.id)}
                // A link may pick a filter past the edge.
                onLayout={row.id === initialTab ? (e) => { firstX.current = Math.max(0, e.nativeEvent.layout.x - space.xl); } : undefined}
                style={({ pressed }) => [styles.filter, on && styles.filterOn, pressed && pressedStyle]}
              >
                <Text role="label" tone={on ? "onInk" : "ink"}>{row.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      {pending ? (
        <Skeleton style={styles.bone} />
      ) : broken ? (
        <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={retry} />
      ) : rows.length === 0 && !more && failed.length === 0 && emptyTab?.empty ? (
        // Liked's empty page (MESITA-6344), with the tab's one way to fill it.
        <EmptyState
          icon={emptyTab.icon}
          title={t(emptyTab.empty)}
          message={t(emptyTab.line)}
          action={{ label: t(emptyTab.action), onPress: () => onEmpty(tab) }}
        />
      ) : (
        <ScrollView contentContainerStyle={styles.body}>
          {failed.length > 0 ? (
            <Pressable accessibilityRole="button" onPress={retry} style={styles.missing}>
              <Text role="small" tone="muted">{t("tickets.someFailed")}</Text>
              <Text role="label">{t("pay.checkoutRetry")}</Text>
            </Pressable>
          ) : null}
          {rows.length > 0 ? <TicketList rows={rows} groups={{ open: t("tickets.now"), over: t("tickets.earlier") }} onOpen={open} /> : null}
          {more ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ busy: visits.isFetchingNextPage }}
              disabled={visits.isFetchingNextPage}
              onPress={() => void visits.fetchNextPage()}
              style={({ pressed }) => [styles.more, pressed && pressedStyle]}
            >
              <Text role="label">{t(visits.isFetchingNextPage ? "tickets.loadingMore" : "tickets.loadMore")}</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page, gap: space.sm },
  filters: { gap: 6, paddingHorizontal: space.sm },
  filter: { height: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center" },
  filterOn: { backgroundColor: colors.meHero, borderColor: colors.meHero },
  bone: { flex: 1, marginHorizontal: space.sm, marginBottom: space.sm, borderRadius: radius.panel },
  body: { paddingHorizontal: space.sm, paddingBottom: space.sm, gap: space.sm },
  missing: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.md },
  more: { height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
});
