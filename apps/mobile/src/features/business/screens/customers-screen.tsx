import { useInfiniteQuery } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { GuestAvatar } from "@/components/badges";
import { DetailSheet } from "@/components/detail-sheet";
import { FilterBanner } from "@/components/filter-banner";
import { OlderButton } from "@/components/older-button";
import { StatGrid } from "@/components/stat-grid";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { useLocale } from "@/lib/i18n/useT";
import { colors, space } from "@/theme";

import { useBusinessIdentity } from "../access/queries";
import { useBusinessT } from "../access/words";
import { listCustomers, type CustomerRow } from "../monitor/api";
import { ExportButton } from "../monitor/export-button";
import { useLiveRefresh } from "../monitor/live";
import { count, customerLabel, customerParam, customerListHref, monitorHref, money, when } from "../monitor/model";
import { MonitorCard, MonitorEmpty, MonitorPage } from "../monitor/monitor-page";

/** MONITOR › CUSTOMERS (web-business customers/page.tsx + CustomersList):
 *  guests with money rows here, what the place owes each; ?id= shows one. */
export function CustomersScreen({ placeId, customerId }: { placeId: string; customerId?: string }) {
  const customer = customerParam(customerId);
  const router = useRouter();
  const { guestId } = useSession();
  const languageOn = useBusinessIdentity().data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  const locale = useLocale();
  const lng = languageOn ? locale : "en";
  const list = useInfiniteQuery({
    queryKey: ["business", "customers", guestId, placeId, customer],
    queryFn: ({ pageParam }) => listCustomers(placeId, customer, pageParam),
    initialPageParam: null as Parameters<typeof listCustomers>[2],
    getNextPageParam: (last) => last.next ?? undefined,
  });
  const fresh = useLiveRefresh(placeId, list.data, () => list.refetch(), (d) => d?.pages.flatMap((p) => p.rows.map((r) => r.customer)) ?? []);
  const first = list.data?.pages[0];
  const rows = list.data?.pages.flatMap((p) => p.rows) ?? [];
  const [openKey, setOpenKey] = useState<string | null>(null);
  // Filtered to one guest, their card opens by itself, as on the web.
  const [closedAuto, setClosedAuto] = useState(false);
  const shownKey = openKey ?? (customer && rows.length === 1 && !closedAuto ? rows[0].customer : null);
  const open = shownKey ? rows.find((r) => r.customer === shownKey) : undefined;
  const tz = first?.timezone ?? "America/Mexico_City";
  const go = (href: string) => router.push(href as Href);

  return (
    <MonitorPage
      tab="customers"
      t={t}
      action={<ExportButton placeId={placeId} kind="customers" filter={{ id: customer, customer: null }} name="customers" />}
      pending={list.isPending}
      error={list.error}
      refreshing={list.isRefetching && !list.isFetchingNextPage}
      onRefresh={() => void list.refetch()}
    >
      {first ? (
        <>
          {first.analytics ? (
            <StatGrid
              stats={[
                { label: "Customers", value: count(first.analytics.customers) },
                { label: "Liked your place", value: count(first.analytics.saved) },
                { label: "Visited", value: count(first.analytics.visited) },
                { label: "Returning", value: count(first.analytics.returning) },
                { label: "Bought vouchers", value: count(first.analytics.bought) },
                { label: "Visits", value: count(first.analytics.visits) },
                { label: "Spent", value: money(first.analytics.spent_cents, first.currency), wide: true },
                { label: "Average spent", value: money(first.analytics.average_spent_cents, first.currency), wide: true },
                { label: "You owe", value: money(first.analytics.owed_cents, first.currency), wide: true },
              ]}
            />
          ) : null}
          <MonitorCard>
            {customer ? (
              <FilterBanner sentence={t("customers.showing", { guest: rows[0]?.guest ?? t("customers.oneGuest") })} onClear={() => router.replace(monitorHref(placeId, "customers") as Href)} />
            ) : (
              <View style={styles.summary}>
                <Text role="label">{t("customers.count", { count: first.count, n: first.count.toLocaleString(lng) })}</Text>
                <Text role="label" tone="muted">
                  ·
                </Text>
                <Text role="label" style={styles.num}>
                  {t("customers.owe", { amount: money(first.owed_cents, first.currency) })}
                </Text>
              </View>
            )}
            {rows.length === 0 ? (
              <MonitorEmpty text={customer ? t("customers.guestEmpty") : t("customers.empty")} />
            ) : (
              rows.map((c, i) => <CustomerItem key={c.customer} c={c} first={i === 0} fresh={fresh.has(c.customer)} timezone={tz} lng={lng} onOpen={() => setOpenKey(c.customer)} />)
            )}
            {list.hasNextPage || list.isFetchNextPageError ? (
              <OlderButton
                loading={list.isFetchingNextPage}
                error={list.isFetchNextPageError ? (list.error?.message ?? null) : null}
                onPress={() => void list.fetchNextPage()}
              />
            ) : null}
          </MonitorCard>
        </>
      ) : null}
      {open ? (
        <DetailSheet
          open
          onClose={() => {
            setOpenKey(null);
            setClosedAuto(true);
          }}
          face={<GuestAvatar photo={open.face?.avatar_url ?? null} instagram={open.face?.instagram ?? false} size={40} />}
          title={open.guest}
          sub={`${customerLabel(open.customer)} · ${t("customers.lastSeen", { when: when(open.last_seen, tz, lng) })}`}
          figure={money(open.spent_cents, open.currency)}
          lines={[
            { label: "Liked", value: open.saved ? "Yes" : "No" },
            { label: "Visits", value: count(open.visits) },
            { label: "Spent", value: money(open.spent_cents, open.currency) },
            { label: "Credit (you owe)", value: money(open.owed_cents, open.currency) },
            { label: "Vouchers", value: count(open.vouchers) },
          ]}
          actions={[
            { label: "Visits", icon: "receipt", onPress: () => go(customerListHref(placeId, "visits", open.customer)) },
            { label: "Vouchers", icon: "ticket", onPress: () => go(customerListHref(placeId, "vouchers", open.customer)) },
            { label: "Views", icon: "eye", onPress: () => go(customerListHref(placeId, "views", open.customer)) },
            { label: "Gifts", icon: "gift", onPress: () => go(customerListHref(placeId, "gifts", open.customer)) },
            { label: "Card payments", icon: "card", onPress: () => go(customerListHref(placeId, "card-payments", open.customer)) },
          ]}
        />
      ) : null}
    </MonitorPage>
  );
}

/** One guest (the web's phone row): face · who and when · their credit, then what they did. */
function CustomerItem({ c, first, fresh, timezone, lng, onOpen }: { c: CustomerRow; first: boolean; fresh: boolean; timezone: string; lng: string; onOpen: () => void }) {
  const did = [c.saved ? "Liked" : null, `Visits ${c.visits}`, `Vouchers ${c.vouchers}`, `Spent ${money(c.spent_cents, c.currency)}`].filter(Boolean).join(" · ");
  return (
    <Pressable accessibilityRole="button" onPress={onOpen} style={({ pressed }) => [styles.row, !first && styles.divider, fresh && styles.fresh, pressed && styles.pressed]}>
      <GuestAvatar photo={c.face?.avatar_url ?? null} instagram={c.face?.instagram ?? false} size={32} />
      <View style={styles.flex}>
        <Text role="label" numberOfLines={1}>
          {c.guest}
        </Text>
        <Text role="caption" tone="muted">
          {customerLabel(c.customer)} · {when(c.last_seen, timezone, lng)}
        </Text>
        <Text role="caption" tone="muted" style={styles.num}>
          {did}
        </Text>
      </View>
      <View style={styles.credit}>
        <Text role="caption" tone="muted">
          Credit
        </Text>
        <Text role="label" style={styles.num}>
          {money(c.owed_cents, c.currency)}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, paddingHorizontal: 20, paddingVertical: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  num: { fontVariant: ["tabular-nums"] },
  row: { flexDirection: "row", alignItems: "flex-start", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 44 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.fillSoft },
  /** A guest the place's channel just brought in (MESITA-6360). */
  fresh: { backgroundColor: colors.freshRow },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  credit: { alignItems: "flex-end" },
});
