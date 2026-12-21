import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { usePeriod } from "../monitor/period";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { GuestAvatar } from "@/components/badges";
import { DetailSheet } from "@/components/detail-sheet";
import { FilterBanner } from "@/components/filter-banner";
import { Skeleton } from "@/components/skeleton";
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

/** ACTIVITY › ENGAGEMENT (web views/page.tsx + EngagementCard + ViewsLog,
 *  MESITA-7474, MESITA-7586, MESITA-7634): one card whose rows Views ·
 *  Clicks · Likes are the numbers and the picker, with the open one's own
 *  numbers under them. Clicks and Likes end with their table; Views has none,
 *  since a view never says who. The Likes route opens on Likes; ?customer=
 *  shows one guest's clicks, with no card. */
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
      {customer ? null : (
        <>
          {summary.isError ? (
            <View style={styles.missing} accessibilityRole="text">
              <Text role="small" tone="muted">
                {t("views.summaryError")}
              </Text>
            </View>
          ) : null}
          <EngagementCard tab={tab} data={s ?? null} t={t} onPick={setTab} label={label} />
        </>
      )}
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

type EngagementRow = { key: string; label: string; value: string; note: string };

/** A row's words: the label, then its one-line meaning (MESITA-7470). */
function RowWords({ label, note }: { label: string; note: string }) {
  return (
    <View style={styles.words}>
      <Text role="rowStrong">{label}</Text>
      <Text role="voucherNote" tone="muted">
        {note}
      </Text>
    </View>
  );
}

/** Engagement in one card (the web's EngagementCard, MESITA-7634, Pato
 *  2026-12-21: "engagement views and all that"): Views · Clicks · Likes, one
 *  row each with its one-line meaning and its number; the row is the picker,
 *  so no pills repeat the words; the open one sits on `fill`. Under them, in
 *  the same card, what only the open one can say: Views, where the card was
 *  seen; Clicks, how many guests, how many came back, how many were signed
 *  out; Likes, how many clicks became one. No chart yet. */
function EngagementCard({
  tab,
  data,
  t,
  onPick,
  label,
}: {
  tab: EngagementTab;
  data: PlaceViews | null;
  t: BusinessT;
  onPick: (k: EngagementTab) => void;
  label: (k: EngagementTab) => string;
}) {
  const a = data?.analytics;
  const src = data?.sources;
  const n = (v: number | null | undefined) => (v === null || v === undefined ? "—" : count(v));
  const top: Record<EngagementTab, { value: string; note: string }> = {
    views: { value: n(data?.impressions), note: t("monitor.note.views") },
    clicks: { value: n(a?.views ?? data?.views), note: t("monitor.note.clicks") },
    likes: { value: n(data?.likes), note: t("monitor.note.likes") },
  };
  const clicks = a?.views ?? data?.views ?? 0;
  const more: EngagementRow[] = !data
    ? []
    : tab === "views"
      ? [
          { key: "home", label: t("monitor.label.home"), value: n(src?.home), note: t("monitor.note.home") },
          { key: "search", label: t("monitor.label.search"), value: n(src?.search), note: t("monitor.note.search") },
          { key: "memo", label: t("monitor.label.memo"), value: n(src?.memo), note: t("monitor.note.memo") },
          { key: "social", label: t("monitor.label.social"), value: n(src?.social), note: t("monitor.note.social") },
        ]
      : tab === "clicks" && a
        ? [
            { key: "guests", label: t("monitor.label.guests"), value: count(a.viewers), note: t("monitor.note.guests") },
            { key: "back", label: t("monitor.label.cameBack"), value: count(a.returning), note: t("monitor.note.cameBack") },
            { key: "anon", label: t("monitor.label.anonymous"), value: count(a.anonymous), note: t("monitor.note.anonymous") },
          ]
        : [];
  return (
    <View style={styles.card} accessibilityRole="tablist" accessibilityLabel={t("common.label.engagement")}>
      {(["views", "clicks", "likes"] as const).map((k, i) => {
        const on = k === tab;
        return (
          <Pressable
            key={k}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${label(k)}: ${top[k].value}`}
            onPress={() => onPick(k)}
            style={({ pressed }) => [styles.row, i > 0 && styles.line, on && styles.lit, pressed && pressedStyle]}
          >
            <RowWords label={label(k)} note={top[k].note} />
            <Text role="figure">{top[k].value}</Text>
          </Pressable>
        );
      })}
      {more.map((r) => (
        <View key={r.key} style={[styles.row, styles.line]} accessible accessibilityLabel={`${r.label}: ${r.value}`}>
          <RowWords label={r.label} note={r.note} />
          <Text role="rowValue">{r.value}</Text>
        </View>
      ))}
      {tab === "likes" && data && clicks > 0 ? (
        <View style={[styles.row, styles.line]}>
          <Text role="voucherNote" tone="muted">
            {t("monitor.label.likeRate", { rate: `${Math.round((data.likes / clicks) * 100)}%` })}
          </Text>
        </View>
      ) : null}
    </View>
  );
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
  card: { borderRadius: radius.lg, backgroundColor: colors.paper, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: space.lg, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 64 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
  lit: { backgroundColor: colors.fill },
  words: { flex: 1, minWidth: 0, gap: 2 },
  missing: { borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, borderRadius: radius["2xl"], paddingHorizontal: space.lg, paddingVertical: space.md },
  bones: { gap: space.sm },
  bone: { height: 20, borderRadius: radius.md },
});
