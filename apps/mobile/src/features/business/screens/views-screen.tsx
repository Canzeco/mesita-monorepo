import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { GuestAvatar } from "@/components/badges";
import { DetailSheet } from "@/components/detail-sheet";
import { FilterBanner } from "@/components/filter-banner";
import { OlderButton } from "@/components/older-button";
import { Skeleton } from "@/components/skeleton";
import { StatGrid } from "@/components/stat-grid";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { useLocale } from "@/lib/i18n/useT";
import { openExternal } from "@/lib/open-external";
import { colors, radius, space } from "@/theme";

import { useBusinessIdentity } from "../access/queries";
import { useBusinessT, type BusinessT } from "../access/words";
import { getPlaceViews, listCustomers, listViewsLog, type ViewEvent } from "../monitor/api";
import { count, customerHref, customerListHref, customerParam, monitorHref, money, when } from "../monitor/model";
import { ExportButton } from "../monitor/export-button";
import { MonitorCard, MonitorEmpty, MonitorPage } from "../monitor/monitor-page";

/** One decimal, no trailing ".0": 1.2, 15, 1.5. */
const oneDecimal = (n: number) => String(Math.round(n * 10) / 10).replace(/\.0$/, "");

/** "1.2K followers", "1.5M followers"; null with none. */
function followersLine(n: number, t: BusinessT): string | null {
  if (n <= 0) return null;
  const text = n < 1000 ? String(n) : n < 999_950 ? `${oneDecimal(n / 1000)}K` : `${oneDecimal(n / 1_000_000)}M`;
  return t("views.followers", { count: n, n: text });
}

function handleLine(e: ViewEvent, t: BusinessT): string | null {
  const parts = [e.person.handle ? `@${e.person.handle}` : null, followersLine(e.person.followers, t)].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/** An event's key: what happened, when and who. */
const eventId = (e: ViewEvent) => `${e.kind}-${e.at}-${e.customer ?? "guest"}`;

/** MONITOR › VIEWS (web views/page.tsx + ViewsLog): the summary, then who
 *  viewed, liked or shared the place; ?customer= shows one guest. */
export function ViewsScreen({ placeId, customer: customerRaw }: { placeId: string; customer?: string }) {
  const customer = customerParam(customerRaw);
  const router = useRouter();
  const { guestId } = useSession();
  const languageOn = useBusinessIdentity().data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  const locale = useLocale();
  const lng = languageOn ? locale : "en";
  const summary = useQuery({ queryKey: ["business", "views", guestId, placeId], queryFn: () => getPlaceViews(placeId), enabled: !customer });
  const log = useInfiniteQuery({
    queryKey: ["business", "views-log", guestId, placeId, customer],
    queryFn: ({ pageParam }) => listViewsLog(placeId, customer, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next ?? undefined,
  });
  const events = log.data?.pages.flatMap((p) => p.events) ?? [];
  const tz = summary.data?.timezone ?? "America/Mexico_City";
  const [openId, setOpenId] = useState<string | null>(null);
  const open = openId ? events.find((e) => eventId(e) === openId) : undefined;
  const s = summary.data;
  const a = s?.analytics ?? (s ? { views: s.views, anonymous: 0, viewers: 0, returning: 0, views7d: 0, views30d: 0, viewers30d: 0 } : null);

  return (
    <MonitorPage
      tab="views"
      t={t}
      action={<ExportButton placeId={placeId} kind="views" filter={{ id: null, customer }} name="views" timezone={tz} />}
      pending={log.isPending}
      error={log.isFetchNextPageError ? null : log.error}
      refreshing={(log.isRefetching && !log.isFetchingNextPage) || summary.isRefetching}
      onRefresh={() => {
        void log.refetch();
        if (!customer) void summary.refetch();
      }}
    >
      {log.data ? (
        <>
          {customer ? null : s && a ? (
            <StatGrid
              stats={[
                { label: "Views", value: count(a.views), wide: true },
                { label: "Anonymous views", value: count(a.anonymous) },
                { label: "Guests who viewed", value: count(a.viewers) },
                { label: "Returning guests", value: count(a.returning) },
                { label: "Last 7 days", value: count(a.views7d) },
                { label: "Last 30 days", value: count(a.views30d) },
                { label: "Guests, last 30 days", value: count(a.viewers30d) },
                { label: "Likes", value: count(s.likes) },
                { label: "Shares", value: count(s.shares) },
              ]}
            />
          ) : summary.isError ? (
            <View style={styles.missing} accessibilityRole="text">
              <Text role="small" tone="muted">
                {t("views.summaryError")}
              </Text>
            </View>
          ) : null}
          <MonitorCard>
            {customer ? (
              <FilterBanner
                sentence={t("views.filtered", { name: events[0]?.person.name ?? t("views.thisGuest") })}
                onClear={() => router.replace(monitorHref(placeId, "views") as Href)}
              />
            ) : null}
            {events.length === 0 ? (
              <MonitorEmpty text={customer ? t("views.emptyFiltered") : t("views.empty")} />
            ) : (
              events.map((e, i) => <EventItem key={`${i}|${e.kind}|${e.at}`} event={e} first={i === 0} t={t} timezone={tz} lng={lng} onOpen={() => setOpenId(eventId(e))} />)
            )}
            {log.hasNextPage || log.isFetchNextPageError ? (
              <OlderButton loading={log.isFetchingNextPage} error={log.isFetchNextPageError ? (log.error?.message ?? null) : null} onPress={() => void log.fetchNextPage()} />
            ) : null}
          </MonitorCard>
        </>
      ) : null}
      {open ? <EventSheet placeId={placeId} event={open} t={t} timezone={tz} lng={lng} onClose={() => setOpenId(null)} onGo={(href) => router.push(href as Href)} /> : null}
    </MonitorPage>
  );
}

function EventItem({ event, first, t, timezone, lng, onOpen }: { event: ViewEvent; first: boolean; t: BusinessT; timezone: string; lng: string; onOpen: () => void }) {
  const handle = handleLine(event, t);
  return (
    <Pressable accessibilityRole="button" onPress={onOpen} style={({ pressed }) => [styles.row, !first && styles.divider, pressed && styles.pressed]}>
      <GuestAvatar photo={event.person.avatarUrl} instagram={event.person.instagram} size={32} />
      <View style={styles.flex}>
        <Text role="small" numberOfLines={1}>
          <Text role="label" tone={event.customer ? "ink" : "muted"}>
            {event.person.name}
          </Text>{" "}
          {t(`views.verb.${event.kind}`)}
        </Text>
        {handle ? (
          <Text role="caption" tone="muted" numberOfLines={1}>
            {handle}
          </Text>
        ) : null}
      </View>
      <Text role="caption" tone="muted" style={styles.time}>
        {when(event.at, timezone, lng)}
      </Text>
    </Pressable>
  );
}

/** One event: what happened, then the guest's totals here. */
function EventSheet({
  placeId,
  event,
  t,
  timezone,
  lng,
  onClose,
  onGo,
}: {
  placeId: string;
  event: ViewEvent;
  t: BusinessT;
  timezone: string;
  lng: string;
  onClose: () => void;
  onGo: (href: string) => void;
}) {
  const { guestId } = useSession();
  const { customer } = event;
  const guest = useQuery({
    queryKey: ["business", "customers", guestId, placeId, customer, "sheet"],
    queryFn: () => listCustomers(placeId, customer).then((p) => p.rows[0] ?? null),
    enabled: Boolean(customer),
  });
  const handle = handleLine(event, t);
  const g = guest.data;
  return (
    <DetailSheet
      open
      onClose={onClose}
      face={<GuestAvatar photo={event.person.avatarUrl} instagram={event.person.instagram} size={40} />}
      title={t(`views.title.${event.kind}`, { name: event.person.name })}
      sub={[handle, when(event.at, timezone, lng)].filter(Boolean).join(" · ")}
      lines={
        g
          ? [
              { label: "Liked", value: g.saved ? "Yes" : "—" },
              { label: "Visits", value: String(g.visits) },
              { label: "Spent", value: money(g.spent_cents, g.currency) },
              { label: "Credit (you owe)", value: money(g.owed_cents, g.currency) },
              { label: "Vouchers", value: String(g.vouchers) },
              { label: "Last seen", value: when(g.last_seen, timezone, lng) },
            ]
          : []
      }
      actions={[
        ...(event.person.handle ? [{ label: `@${event.person.handle}`, icon: "instagram" as const, onPress: () => void openExternal(`https://www.instagram.com/${encodeURIComponent(event.person.handle ?? "")}/`) }] : []),
        ...(customer
          ? [
              { label: "Customer card", icon: "circle-user" as const, onPress: () => onGo(customerHref(placeId, customer)) },
              { label: "All their views", icon: "eye" as const, onPress: () => onGo(customerListHref(placeId, "views", customer)) },
            ]
          : []),
      ]}
    >
      {!customer ? (
        <Text role="small" tone="muted">
          {t("views.signedOut")}
        </Text>
      ) : guest.isPending ? (
        <View style={styles.bones} accessibilityLabel={t("views.totalsLoading")}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} style={styles.bone} />
          ))}
        </View>
      ) : guest.isError ? (
        <Text role="small" tone="danger" accessibilityRole="alert">
          {t("views.totalsError")}
        </Text>
      ) : null}
    </DetailSheet>
  );
}

const styles = StyleSheet.create({
  missing: { borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, borderRadius: radius["2xl"], paddingHorizontal: space.lg, paddingVertical: space.md },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: 10, minHeight: 56 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.fillSoft },
  flex: { flex: 1, minWidth: 0 },
  time: { alignSelf: "flex-start", paddingTop: 2, fontVariant: ["tabular-nums"] },
  bones: { gap: space.sm },
  bone: { height: 20, borderRadius: radius.md },
});
