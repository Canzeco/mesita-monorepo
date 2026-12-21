import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { usePeriod } from "../monitor/period";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { GuestAvatar } from "@/components/badges";
import { DetailSheet } from "@/components/detail-sheet";
import { FilterBanner } from "@/components/filter-banner";
import { Skeleton } from "@/components/skeleton";
import { StatGrid } from "@/components/stat-grid";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { useLocale } from "@/lib/i18n/useT";
import { openExternal } from "@/lib/open-external";
import { businessColors as colors, pressedStyle, radius, space } from "@/theme";

import { useBusinessIdentity } from "../access/queries";
import { useBusinessT, type BusinessT } from "../access/words";
import { getPlaceViews, listCustomers, listViewsLog, type PlaceViews, type ViewEvent, type ViewsList } from "../monitor/api";
import { count, customerHref, customerListHref, customerParam, knownTotal, monitorHref, money, when } from "../monitor/model";
import { ExportButton } from "../monitor/export-button";
import { MonitorCard, MonitorEmpty, MonitorPage, TableFoot, TableHead } from "../monitor/monitor-page";
import { guestLine, PhoneRows, type PhoneRow } from "../monitor/phone-rows";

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

/** Engagement's three lists (the web's EngagementTab, MESITA-7542). */
type EngagementTab = "views" | "clicks" | "likes";

/** ACTIVITY › ENGAGEMENT (web views/page.tsx + ViewsAnalytics + ViewsLog,
 *  MESITA-7474, MESITA-7586): Views · Clicks · Likes on top, each with its
 *  one-line meaning; then three pills of the same names, each with its own
 *  analytics. Clicks and Likes end with their table; Views has none, since a
 *  view never says who. The Likes route opens on Likes; ?customer= shows one
 *  guest's clicks, with no numbers and no pills. */
export function ViewsScreen({ placeId, list, customer: customerRaw }: { placeId: string; list: ViewsList; customer?: string }) {
  const customer = customerParam(customerRaw);
  const router = useRouter();
  const { guestId } = useSession();
  const languageOn = useBusinessIdentity().data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  const locale = useLocale();
  const lng = languageOn ? locale : "en";
  const [tab, setTab] = useState<EngagementTab>(customer ? "clicks" : list === "likes" ? "likes" : "views");
  // The table's list: the data calls a click a view.
  const logList: ViewsList = tab === "likes" ? "likes" : "views";
  // MESITA-6754: the totals, analytics and log follow the period.
  const period = usePeriod();
  const summary = useQuery({ queryKey: ["business", "views", guestId, placeId, period], queryFn: () => getPlaceViews(placeId, period), enabled: !customer });
  const log = useInfiniteQuery({
    queryKey: ["business", "views-log", logList, guestId, placeId, customer, period],
    queryFn: ({ pageParam }) => listViewsLog(placeId, logList, customer, pageParam, period),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next ?? undefined,
    enabled: tab !== "views",
  });
  const events = log.data?.pages.flatMap((p) => p.events) ?? [];
  // The log carries no count: the whole number is known once nothing older is
  // left. Likes' comes with the summary.
  const total = knownTotal(logList === "likes" ? (summary.data?.likes ?? null) : null, events.length, Boolean(log.hasNextPage));
  const tz = summary.data?.timezone ?? "America/Mexico_City";
  const [openId, setOpenId] = useState<string | null>(null);
  const open = openId ? events.find((e) => eventId(e) === openId) : undefined;
  const s = summary.data;
  const a = s?.analytics ?? (s ? { views: s.views, anonymous: 0, viewers: 0, returning: 0, views7d: 0, views30d: 0, viewers30d: 0 } : null);
  const viewsOnly = tab === "views";
  const label = (k: EngagementTab) => (k === "views" ? t("common.label.views") : k === "clicks" ? t("common.label.clicks") : t("monitor.label.likes"));

  return (
    <MonitorPage
      tab="views"
      t={t}
      action={viewsOnly ? undefined : <ExportButton placeId={placeId} kind={logList} filter={{ id: null, customer }} name={logList === "likes" ? "likes" : "clicks"} timezone={tz} />}
      pending={viewsOnly ? summary.isPending : log.isPending}
      error={viewsOnly ? summary.error : log.isFetchNextPageError ? null : log.error}
      refreshing={(log.isRefetching && !log.isFetchingNextPage) || summary.isRefetching}
      onRefresh={() => {
        if (!viewsOnly) void log.refetch();
        if (!customer) void summary.refetch();
      }}
    >
      {customer ? null : s && a ? (
        <StatGrid
          stats={[
            { label: t("common.label.views"), value: s.impressions === null ? "—" : count(s.impressions), note: t("monitor.note.views") },
            { label: t("common.label.clicks"), value: count(a.views), note: t("monitor.note.clicks") },
            { label: t("monitor.label.likes"), value: count(s.likes), note: t("monitor.note.likes") },
          ]}
        />
      ) : summary.isError ? (
        <View style={styles.missing} accessibilityRole="text">
          <Text role="small" tone="muted">
            {t("views.summaryError")}
          </Text>
        </View>
      ) : null}
      {customer ? null : (
        <View style={styles.pills} accessibilityRole="tablist" accessibilityLabel={t("common.label.engagement")}>
          {(["views", "clicks", "likes"] as const).map((k) => {
            const lit = k === tab;
            return (
              <Pressable
                key={k}
                accessibilityRole="tab"
                accessibilityState={{ selected: lit }}
                onPress={() => setTab(k)}
                hitSlop={4}
                style={({ pressed }) => [styles.pill, lit && styles.lit, pressed && pressedStyle]}
              >
                <Text role="label" tone={lit ? "onInk" : "muted"} numberOfLines={1}>
                  {label(k)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
      {customer || !s ? null : <EngagementNumbers tab={tab} data={s} t={t} />}
      {!viewsOnly && log.data ? (
        <MonitorCard>
          <TableHead title={label(tab)} total={total} />
          {customer ? (
            <FilterBanner
              sentence={t("views.filtered", { name: events[0]?.person.name ?? t("views.thisGuest") })}
              onClear={() => router.replace(monitorHref(placeId, "views") as Href)}
            />
          ) : null}
          {events.length === 0 ? (
            <MonitorEmpty text={customer ? t("views.emptyFiltered") : t(logList === "likes" ? "views.emptyLikes" : "views.empty")} />
          ) : (
            <PhoneRows rows={events.map((e, i) => ({ e, i }))} describe={({ e, i }) => eventRow(e, i, tz, lng)} onOpen={({ e }) => setOpenId(eventId(e))} />
          )}
          <TableFoot
            t={t}
            shown={events.length}
            total={total}
            more={Boolean(log.hasNextPage)}
            busy={log.isFetchingNextPage}
            error={log.isFetchNextPageError ? (log.error?.message ?? null) : null}
            onOlder={() => void log.fetchNextPage()}
          />
        </MonitorCard>
      ) : null}
      {open ? <EventSheet placeId={placeId} event={open} t={t} timezone={tz} lng={lng} onClose={() => setOpenId(null)} onGo={(href) => router.push(href as Href)} /> : null}
    </MonitorPage>
  );
}

/** Each list's own numbers (the web's EngagementAnalytics, MESITA-7542, no
 *  chart yet): Views, where the card was seen; Clicks, how many guests, how
 *  many came back, how many were signed out; Likes, how many clicks became one. */
function EngagementNumbers({ tab, data, t }: { tab: EngagementTab; data: PlaceViews; t: BusinessT }) {
  const a = data.analytics;
  const src = data.sources;
  const n = (v: number | undefined) => (v === undefined ? "—" : count(v));
  if (tab === "views") {
    return (
      <StatGrid
        stats={[
          { label: t("monitor.label.home"), value: n(src?.home), note: t("monitor.note.home") },
          { label: t("monitor.label.search"), value: n(src?.search), note: t("monitor.note.search") },
          { label: t("monitor.label.memo"), value: n(src?.memo), note: t("monitor.note.memo") },
          { label: t("monitor.label.social"), value: n(src?.social), note: t("monitor.note.social") },
        ]}
      />
    );
  }
  if (tab === "clicks") {
    return a ? (
      <StatGrid
        stats={[
          { label: t("monitor.label.guests"), value: count(a.viewers), note: t("monitor.note.guests") },
          { label: t("monitor.label.cameBack"), value: count(a.returning), note: t("monitor.note.cameBack") },
          { label: t("monitor.label.anonymous"), value: count(a.anonymous), note: t("monitor.note.anonymous"), wide: true },
        ]}
      />
    ) : null;
  }
  const clicks = a?.views ?? data.views;
  return clicks > 0 ? (
    <Text role="small" tone="muted">
      {t("monitor.label.likeRate", { rate: `${Math.round((data.likes / clicks) * 100)}%` })}
    </Text>
  ) : null;
}

/** "1.2K", "15", "1.5M": the follower count without its word, for a line. */
const followersShort = (n: number) => (n < 1000 ? String(n) : n < 999_950 ? `${oneDecimal(n / 1000)}K` : `${oneDecimal(n / 1_000_000)}M`);

/** One event as the web's phone row (MESITA-6550/6551): "#code · when"
 *  under the name, Instagram as a line under it. */
function eventRow(e: ViewEvent, i: number, timezone: string, lng: string): PhoneRow {
  const ig = [e.person.handle ? `@${e.person.handle}` : null, e.person.followers > 0 ? followersShort(e.person.followers) : null].filter(Boolean).join(" · ");
  return {
    key: `${i}|${e.kind}|${e.at}`,
    face: <GuestAvatar photo={e.person.avatarUrl} instagram={e.person.instagram} size={32} />,
    faceWidth: 32,
    name: e.person.name,
    quiet: !e.customer,
    sub: guestLine(e.customer, when(e.at, timezone, lng)),
    lines: [{ label: "Instagram", value: ig || "—" }],
  };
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
              { label: "All their clicks", icon: "eye" as const, onPress: () => onGo(customerListHref(placeId, "views", customer)) },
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
  pills: { flexDirection: "row", alignSelf: "flex-start", gap: 2, padding: 4, borderRadius: radius.full, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  pill: { minHeight: 36, justifyContent: "center", paddingHorizontal: space.md, borderRadius: radius.full },
  lit: { backgroundColor: colors.ink },
  missing: { borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, borderRadius: radius["2xl"], paddingHorizontal: space.lg, paddingVertical: space.md },
  bones: { gap: space.sm },
  bone: { height: 20, borderRadius: radius.md },
});
