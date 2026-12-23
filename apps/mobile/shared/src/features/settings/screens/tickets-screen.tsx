import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import type { IconName } from "@/components/icon";
import { PageTabs } from "@/components/page-tabs";
import { TaskHeader } from "@/components/task-header";
import { Text } from "@/components/text";
import { useCapabilities } from "@/features/auth";
import { useMarkAreaSeen } from "@/features/notifications";
import { BIDS_KEY, readBids, type Bid } from "@/features/pay";
import { walletQuery } from "@/features/wallet";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import { TicketList, TicketListWait } from "../components/ticket-list";
import { type GiftLine, giftTickets, voucherTickets, type WalletLine } from "../wallet-lines";
import { listTicketsPage, paymentTickets, type Ticket, visitsWithPayments } from "../hub";
import { refundTickets, type Refund } from "../refund";
import { bidTicketRows, giftTicketRows, inOrder, refundTicketRows, visitTicketRows, voucherTicketRows, type TicketRow } from "../ticket-rows";
import i18n from "@/lib/i18n/config";

// VOUCHERS · BIDS · VISITS · GIFTS · REFUNDS (Pato, 2026-12-14, MESITA-6959: no
// All, and Reservations is Me's own page): Vouchers opens first; Bids shows only
// while the `bids` flag is on. Refunds always shows, empty for a guest with
// none (MESITA-7212), and stands last: it is only for a place that closes
// (Pato, 2026-12-17, MESITA-7220).
// Each tab wears its icon, also on its empty page.
const TABS = [
  { id: "vouchers", get label() { return i18n.t("tickets.label.vouchers"); }, icon: "percent", empty: "tickets.empty.vouchers", line: "tickets.empty.vouchersLine", action: "tickets.empty.vouchersAction" },
  { id: "bids", get label() { return i18n.t("tickets.label.bids"); }, icon: "gavel", empty: "tickets.empty.bids", line: "tickets.empty.bidsLine", action: "tickets.empty.bidsAction" },
  { id: "visits", get label() { return i18n.t("tickets.label.visits"); }, icon: "receipt", empty: "tickets.empty.visits", line: "tickets.empty.visitsLine", action: "tickets.empty.visitsAction" },
  { id: "gifts", get label() { return i18n.t("tickets.label.gifts"); }, icon: "gift", empty: "tickets.empty.gifts", line: "tickets.empty.giftsLine", action: "tickets.empty.giftsAction" },
  { id: "refunds", get label() { return i18n.t("tickets.label.refunds"); }, icon: "rotate-ccw", empty: "tickets.empty.refunds", line: "tickets.empty.refundsLine", action: null },
] as const satisfies readonly { id: string; label: string; icon: IconName; empty: string; line: string; action: string | null }[];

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
  // MESITA-7724: Payments off, an empty tab has no way to fill it.
  const paymentsOn = useCapabilities().payments;
  useMarkAreaSeen("tickets");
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
  const refunds = useQuery(walletQuery(refundTickets));
  const payments = useQuery(walletQuery(paymentTickets));
  // The guest's bids (MESITA-6543): null while the `bids` flag is off, and
  // then no Bids tab.
  const bids = useQuery({ queryKey: [...BIDS_KEY, null, null], queryFn: ({ signal }) => readBids(null, signal) });
  const bidsOn = !!bids.data;
  // A ?tab=bids link while the flag is off (the read answered null) opens
  // Vouchers: the Bids tab is not on the bar then.
  const gone = chosen === "bids" && bids.isSuccess && !bids.data;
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
      <TaskHeader title={t("app.label.tickets")} back={() => (router.canGoBack() ? router.back() : router.replace("/me"))} />
      <PageTabs tabs={TABS.filter((row) => row.id !== "bids" || bidsOn)} on={tab} onPick={setTab} />
      {pending ? (
        <TicketListWait />
      ) : broken ? (
        <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={retry} />
      ) : rows.length === 0 && !more && failed.length === 0 && emptyTab ? (
        // Liked's empty page (MESITA-6344), with the tab's one way to fill it.
        <ScrollView contentContainerStyle={styles.empty}>
        <EmptyState
          icon={emptyTab.icon}
          title={t(emptyTab.empty)}
          message={t(emptyTab.line)}
          action={emptyTab.action && paymentsOn ? { label: t(emptyTab.action), onPress: () => onEmpty(tab) } : undefined}
        />
        </ScrollView>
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
  fill: { flex: 1, backgroundColor: colors.paper },
  // It fills the page, and scrolls on a small phone or with large type.
  empty: { flexGrow: 1 },
  body: { paddingBottom: space.xl, gap: space.md },
  missing: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.lg },
  more: { height: 44, alignItems: "center", justifyContent: "center", marginHorizontal: space.lg, borderRadius: radius.full, backgroundColor: colors.fill },
});
