import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { walletQuery } from "@/features/wallet";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, radius, space } from "@/theme";

import { giftTickets, listTicketsPage, voucherTickets } from "../hub";
import { useT } from "@/lib/i18n/useT";

const TABS = [
  { id: "vouchers", label: "Vouchers", empty: "tickets.empty.vouchers", action: "Find a place" },
  { id: "visits", label: "Visits", empty: "tickets.empty.visits", action: "Pay" },
  { id: "gifts", label: "Gifts", empty: "tickets.empty.gifts", action: "Send Gift" },
] as const;

export type TicketsTab = (typeof TABS)[number]["id"];
type Tab = TicketsTab;

/** The tab a link names, else Visits. */
export function ticketsTab(value: unknown): Tab {
  return TABS.find((row) => row.id === value)?.id ?? "visits";
}


/** Visits, Vouchers, and Gifts, the web Tickets tabs. */
export function TicketsScreen({
  onVisit,
  onGift,
  onVoucher,
  onEmpty,
  initialTab = "visits",
}: {
  onVisit: (id: string) => void;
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
  const visitRows = visits.data?.pages.flatMap((page) => page.tickets) ?? [];
  // Vouchers and Gifts: the one wallet read, each through its own select.
  const vouchers = useQuery(walletQuery(voucherTickets));
  const gifts = useQuery(walletQuery(giftTickets));
  const query = tab === "visits" ? visits : tab === "vouchers" ? vouchers : gifts;
  const rows = tab === "visits" ? visitRows : tab === "vouchers" ? (vouchers.data ?? []) : (gifts.data ?? []);
  const copy = useErrorCopy(query.error);
  const emptyTab = TABS.find((row) => row.id === tab);
  return (
    <View style={styles.fill}>
      <View style={styles.tabs}>
        {TABS.map((row) => (
          <Pressable key={row.id} accessibilityRole="tab" accessibilityState={{ selected: tab === row.id }} onPress={() => setTab(row.id)} style={styles.tab}>
            <Text role="label" tone={tab === row.id ? "ink" : "muted"}>{row.label}</Text>
            {tab === row.id ? <View style={styles.line} /> : null}
          </Pressable>
        ))}
      </View>
      {query.isPending ? <Skeleton style={styles.fill} /> : null}
      {query.isError ? <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} /> : null}
      {query.isSuccess && rows.length === 0 ? (
        <ScrollView contentContainerStyle={styles.page}>
          <Text role="body">{emptyTab ? t(emptyTab.empty) : null}</Text>
          {emptyTab ? (
            <Pressable accessibilityRole="button" onPress={() => onEmpty(tab)}>
              <Text role="label">{emptyTab.action}</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      ) : null}
      {tab === "visits" && visits.isSuccess && visitRows.length > 0 ? (
        <ScrollView contentContainerStyle={styles.page}>
          {visitRows.map((row) => (
            <Pressable key={row.id} accessibilityRole="button" onPress={() => onVisit(row.id)} style={styles.visit}>
              {row.photo ? <Image source={row.photo} style={styles.photo} contentFit="cover" /> : <View style={styles.photo} />}
              <View style={styles.words}>
                <Text role="label">{row.place}</Text>
                {row.headline ? <Text role="body">{row.headline}</Text> : null}
              </View>
              {/* ONE STATUS BOX AT THE RIGHT ON EVERY TICKET (MESITA-5279). */}
              <StatusBox status={row.state} />
            </Pressable>
          ))}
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
          {gifts.data.map((row) => (
            <Pressable key={row.id} accessibilityRole="button" onPress={() => onGift(row.id)} style={styles.visit}>
              <View style={styles.words}>
                <Text role="label">{row.place}</Text>
                <Text role="small" tone="muted">{row.line}</Text>
              </View>
              <StatusBox status={row.state} />
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      {tab === "vouchers" && vouchers.isSuccess && vouchers.data.length > 0 ? (
        <ScrollView contentContainerStyle={styles.page}>
          {vouchers.data.map((row) => (
            <Pressable key={row.id} accessibilityRole="button" onPress={() => onVoucher(row.placeId, row.entryKey)} style={styles.visit}>
              <View style={styles.words}>
                <Text role="label">{row.place}</Text>
                <Text role="small" tone="muted">{row.line}</Text>
              </View>
              <StatusBox status={row.state} />
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  tabs: { flexDirection: "row", backgroundColor: colors.paper },
  tab: { flex: 1, alignItems: "center", paddingVertical: space.md, gap: space.xs },
  line: { height: 2, alignSelf: "stretch", backgroundColor: colors.ad },
  page: { padding: space.lg, gap: space.md },
  visit: { flexDirection: "row", alignItems: "center", gap: space.md },
  photo: { width: 48, height: 48, borderRadius: radius.xl, backgroundColor: colors.fill },
  words: { flex: 1, gap: 2 },
  more: { minHeight: 44, alignItems: "center", justifyContent: "center" },
});
