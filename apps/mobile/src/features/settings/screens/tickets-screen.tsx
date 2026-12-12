import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import type { IconName } from "@/components/icon";
import { PageHead } from "@/components/page-head";
import { Skeleton } from "@/components/skeleton";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { BIDS_KEY, readBids, type Bid } from "@/features/pay";
import { WALLET_KEY, walletQuery } from "@/features/wallet";
import { moneyLabel } from "@/generated/shared/lib/money";
import { EdgeError } from "@/lib/edge";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { toast } from "@/lib/toast";
import { colors, pressedStyle, radius, space } from "@/theme";

import { GIFT_REFUSAL, takeBackGift } from "../gift";
import { giftTickets, listTicketsPage, paymentTickets, visitsWithPayments, voucherTickets, type GiftLine, type Ticket, type WalletLine } from "../hub";
import { bidTicketRows, giftTicketRows, inOrder, isToday, since, visitTicketRows, voucherTicketRows, type TicketRow } from "../ticket-rows";

// ALL · VOUCHERS · BIDS · VISITS · GIFTS (the canvas Pato approved,
// MESITA-6779): All opens first; Bids shows only while the `bids` flag is on.
// Each filter wears its icon on its empty page.
const TABS = [
  { id: "all", label: "All", icon: "ticket", empty: "tickets.empty.all", line: "tickets.empty.allLine", action: "tickets.empty.allAction" },
  { id: "vouchers", label: "Vouchers", icon: "percent", empty: "tickets.empty.vouchers", line: "tickets.empty.vouchersLine", action: "tickets.empty.vouchersAction" },
  { id: "bids", label: "Bids", icon: "gavel", empty: "tickets.empty.bids", line: "tickets.empty.bidsLine", action: "tickets.empty.bidsAction" },
  { id: "visits", label: "Visits", icon: "receipt", empty: "tickets.empty.visits", line: "tickets.empty.visitsLine", action: "tickets.empty.visitsAction" },
  { id: "gifts", label: "Gifts", icon: "gift", empty: "tickets.empty.gifts", line: "tickets.empty.giftsLine", action: "tickets.empty.giftsAction" },
] as const satisfies readonly { id: string; label: string; icon: IconName; empty: string; line: string; action: string }[];

export type TicketsTab = (typeof TABS)[number]["id"];
type Tab = TicketsTab;

/** The tab a link names, else All. */
export function ticketsTab(value: unknown): Tab {
  return TABS.find((row) => row.id === value)?.id ?? "all";
}

/** Every ticket the guest has, in one list. */
export function TicketsScreen({
  onVisit,
  onReceipt,
  onPlace,
  onGift,
  onVoucher,
  onBid,
  onEmpty,
  initialTab = "all",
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
  onEmpty: (tab: Tab) => void;
  initialTab?: Tab;
}) {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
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
  // All: the Bids tab is not on the bar then.
  const tab: Tab = chosen === "bids" && bids.isSuccess && !bids.data ? "all" : chosen;
  // ONE MEAL, ONE TICKET (MESITA-6292): a payment that paid a visit is
  // written on it; every other payment is a row beside them.
  const pages = visits.data?.pages ?? [];
  const cutoff = visits.hasNextPage ? (pages.at(-1)?.next ?? null) : null;
  const visitRows = visitTicketRows(visitsWithPayments(pages.flatMap((page) => page.tickets), payments.data ?? [], cutoff));
  const lists = {
    visits: visitRows,
    vouchers: voucherTicketRows(vouchers.data ?? []),
    bids: bids.data ? bidTicketRows(bids.data) : [],
    gifts: giftTicketRows(gifts.data ?? []),
  };
  const rows = inOrder(tab === "all" ? since([...lists.visits, ...lists.vouchers, ...lists.bids, ...lists.gifts], cutoff) : lists[tab]);
  // What this tab is made of. It waits for all of them, so no row pops in
  // late; it fails only when every one of them failed, else it shows what it
  // has and says some are missing.
  const parts = { all: [visits, payments, bids], visits: [visits, payments], vouchers: [vouchers], bids: [bids], gifts: [gifts] }[tab];
  const pending = parts.some((q) => q.isPending);
  const failed = parts.filter((q) => q.isError);
  const broken = !pending && (failed.length === parts.length || (tab !== "all" && parts[0].isError));
  const copy = useErrorCopy(failed[0]?.error ?? null);
  const retry = () => failed.forEach((q) => void q.refetch());
  const more = (tab === "all" || tab === "visits") && visits.hasNextPage;
  const emptyTab = TABS.find((row) => row.id === tab);
  const open = (row: TicketRow) => {
    if (row.kind === "gifts") return onGift((row.from as GiftLine).id);
    if (row.kind === "bids") return onBid((row.from as Bid).id);
    if (row.kind === "vouchers") {
      const voucher = row.from as WalletLine;
      // A purchase with no credit yet has no entry (MESITA-6776): its place.
      return voucher.entryKey ? onVoucher(voucher.placeId, voucher.entryKey) : onPlace(voucher.placeId);
    }
    const visit = row.from as Ticket;
    if (visit.kind === "visit") onVisit(visit.id);
    else if (visit.paymentId) onReceipt(visit.paymentId);
    else if (visit.placeId) onPlace(visit.placeId);
  };
  // What is under way counts as today.
  const today = rows.filter((row) => row.open || isToday(row.at));
  const earlier = rows.filter((row) => !row.open && !isToday(row.at));
  return (
    <View style={[styles.fill, { paddingTop: insets.top + space.sm }]}>
      <View style={styles.head}>
        <PageHead title="Tickets" onBack={() => (router.canGoBack() ? router.back() : router.replace("/me"))} />
      </View>
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} accessibilityRole="tablist">
          {TABS.filter((row) => row.id !== "bids" || bidsOn).map((row) => {
            const on = row.id === tab;
            return (
              <Pressable
                key={row.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => setTab(row.id)}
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
      ) : rows.length === 0 && !more && failed.length === 0 && emptyTab ? (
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
          {rows.length > 0 ? (
            <View style={styles.box}>
              {today.length > 0 ? <Text role="label" tone="muted" accessibilityRole="header" style={styles.when}>{t("tickets.today")}</Text> : null}
              {today.map((row) => (
                <Row key={row.key} row={row} onOpen={() => open(row)} />
              ))}
              {earlier.length > 0 ? <Text role="label" tone="muted" accessibilityRole="header" style={styles.when}>{t("tickets.earlier")}</Text> : null}
              {earlier.map((row) => (
                <Row key={row.key} row={row} onOpen={() => open(row)} />
              ))}
            </View>
          ) : null}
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

/** One ticket: the place's photo, what it is, where and one fact, the amount
 *  over its one status box. A waiting gift the guest sent keeps its Take back
 *  (MESITA-4324) under it, beside the row's button and never inside it. */
function Row({ row, onOpen }: { row: TicketRow; onOpen: () => void }) {
  const gift = row.kind === "gifts" ? (row.from as GiftLine) : null;
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[row.title, row.detail, row.amount, row.status?.label].filter(Boolean).join(", ")}
        onPress={onOpen}
        style={({ pressed }) => [styles.open, pressed && pressedStyle]}
      >
        {row.photo ? <Image source={{ uri: row.photo }} style={styles.photo} contentFit="cover" /> : <View style={styles.photo} />}
        <View style={styles.words}>
          <Text role="strong" numberOfLines={1}>{row.title}</Text>
          <Text role="small" tone="muted" numberOfLines={1}>{row.detail}</Text>
        </View>
        <View style={styles.side}>
          {row.amount ? <Text role="payLine" numberOfLines={1}>{row.amount}</Text> : null}
          {row.status ? <StatusBox status={row.status} /> : null}
        </View>
      </Pressable>
      {gift?.takeBack ? <TakeBack row={gift} /> : null}
    </View>
  );
}

function TakeBack({ row }: { row: GiftLine }) {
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
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Take back ${row.amount}`}
      accessibilityState={{ busy }}
      disabled={busy}
      onPress={takeBack}
      style={({ pressed }) => [styles.takeBack, pressed && pressedStyle]}
    >
      <Text role="label">Take back</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page, gap: space.sm },
  head: { paddingHorizontal: space.sm },
  filters: { gap: 6, paddingHorizontal: space.sm },
  filter: { height: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center" },
  filterOn: { backgroundColor: colors.meHero, borderColor: colors.meHero },
  bone: { flex: 1, marginHorizontal: space.sm, marginBottom: space.sm, borderRadius: radius.panel },
  body: { paddingHorizontal: space.sm, paddingBottom: space.sm, gap: space.sm },
  box: { gap: space.sm, paddingHorizontal: space.sm, paddingBottom: space.sm, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  when: { paddingHorizontal: space.sm, paddingTop: space.md, paddingBottom: space.xs },
  row: { borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  open: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 6, paddingLeft: 6, paddingRight: space.md },
  photo: { width: 52, height: 52, borderRadius: radius.md, backgroundColor: colors.bone },
  words: { flex: 1, minWidth: 0 },
  side: { alignItems: "flex-end", gap: space.xs },
  takeBack: { minHeight: 44, alignItems: "center", justifyContent: "center", borderTopWidth: 1, borderTopColor: colors.border },
  missing: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.md },
  more: { height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
});
