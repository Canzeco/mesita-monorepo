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
import { DEFAULT_PLACE_TZ } from "@/generated/shared/lib/place-time";
import { openExternal } from "@/lib/open-external";
import { businessColors as colors, pressedStyle, radius, space } from "@/theme";

import { useBusinessIdentity } from "../access/queries";
import { useBusinessLng, useBusinessT, type BusinessT } from "../access/words";
import { getPlaceViews, listCustomers, listViewsLog, type PlaceViews, type ViewEvent, type ViewsList } from "../monitor/api";
import { count, customerHref, customerListHref, customerParam, eventWhen, knownTotal, monitorHref, money, when } from "../monitor/model";
import { ExportButton } from "../monitor/export-button";
import { MonitorCard, MonitorEmpty, MonitorPage, TableFoot, TableHead } from "../monitor/monitor-page";
import { guestLine, PhoneRows, type PhoneRow } from "../monitor/phone-rows";

/** One decimal, no trailing ".0": 1.2, 15, 1.5. */
const oneDecimal = (n: number) => String(Math.round(n * 10) / 10).replace(/\.0$/, "");

/** A count, or a dash with none. */
const n = (v: number | null | undefined) => (v === null || v === undefined ? "—" : count(v));

/** "1.2K", "15", "1.5M": the follower count without its word, for a line. */
const followersShort = (n: number) => (n < 1000 ? String(n) : n < 999_950 ? `${oneDecimal(n / 1000)}K` : `${oneDecimal(n / 1_000_000)}M`);

/** "1.2K followers", "1.5M followers"; null with none. */
function followersLine(n: number, t: BusinessT): string | null {
  if (n <= 0) return null;
  const text = followersShort(n);
  return t("views.followers", { count: n, n: text });
}

function handleLine(e: ViewEvent, t: BusinessT): string | null {
  const parts = [e.person.handle ? `@${e.person.handle}` : null, followersLine(e.person.followers, t)].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/** An event's key: what happened, when and who. */
const eventId = (e: ViewEvent) => `${e.kind}-${e.at}-${e.customer ?? "guest"}`;

/** ACTIVITY › ENGAGEMENT (web views/page.tsx + EngagementNumbers +
 *  EngagementCharts + ViewsLog, MESITA-7474, MESITA-7586, MESITA-7650): the
 *  Activity pattern, as on every other page: the numbers Views · Opens ·
 *  Likes, then each one's own rows under its coloured dot, then one table.
 *  The table is Opens, or Likes on the Likes route or once picked by the two
 *  words in its head; a view never says who, so Views has none. ?customer=
 *  shows one guest's opens, the table alone. No chart yet. */
export function ViewsScreen({ placeId, list: listRaw, customer: customerRaw }: { placeId: string; list: ViewsList; customer?: string }) {
  const customer = customerParam(customerRaw);
  const router = useRouter();
  const { guestId } = useSession();
  const languageOn = useBusinessIdentity().data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  const lng = useBusinessLng(languageOn);
  // The table's list: the data calls an open a view.
  const [logList, setLogList] = useState<ViewsList>(!customer && listRaw === "likes" ? "likes" : "views");
  // MESITA-6754: the totals, analytics and log follow the period.
  const period = usePeriod();
  const summary = useQuery({ queryKey: ["business", "views", guestId, placeId, period], queryFn: () => getPlaceViews(placeId, period), enabled: !customer });
  const log = useInfiniteQuery({
    queryKey: ["business", "views-log", logList, guestId, placeId, customer, period],
    queryFn: ({ pageParam }) => listViewsLog(placeId, logList, customer, pageParam, period),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next ?? undefined,
  });
  const events = log.data?.pages.flatMap((p) => p.events) ?? [];
  // The log carries no count: the whole number is known once nothing older is
  // left. Likes' comes with the summary.
  const total = knownTotal(logList === "likes" ? (summary.data?.likes ?? null) : null, events.length, Boolean(log.hasNextPage));
  const tz = summary.data?.timezone ?? DEFAULT_PLACE_TZ;
  const [openId, setOpenId] = useState<string | null>(null);
  const open = openId ? events.find((e) => eventId(e) === openId) : undefined;
  const s = summary.data ?? null;
  // What the number says, to know that an empty list is not "none" (MESITA-8185).
  const counted = s ? (logList === "likes" ? s.likes : (s.analytics?.views ?? s.views ?? 0)) : 0;
  const label = (k: ViewsList) => (k === "likes" ? t("monitor.label.likes") : t("common.label.clicks"));

  return (
    <MonitorPage
      tab="views"
      t={t}
      action={<ExportButton placeId={placeId} kind={logList} filter={{ id: null, customer }} name={logList === "likes" ? "likes" : "clicks"} timezone={tz} />}
      pending={log.isPending}
      error={log.isFetchNextPageError ? null : log.error}
      refreshing={(log.isRefetching && !log.isFetchingNextPage) || summary.isRefetching}
      onRefresh={() => {
        void log.refetch();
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
          <StatGrid
            stats={[
              { label: t("common.label.views"), value: n(s?.impressions), note: t("monitor.note.views"), wide: true },
              { label: t("common.label.clicks"), value: n(s ? (s.analytics?.views ?? s.views) : null), note: t("monitor.note.clicks"), wide: true },
              { label: t("monitor.label.likes"), value: n(s?.likes), note: t("monitor.note.likes"), wide: true },
            ]}
          />
          {s ? <EngagementRows data={s} t={t} /> : null}
        </>
      )}
      {log.data ? (
        <MonitorCard>
          {customer ? (
            <TableHead title={label("views")} total={total} />
          ) : (
            // The card's title is its picker (web ViewsLog, MESITA-7650).
            <View style={styles.pick} accessibilityRole="tablist">
              {(["views", "likes"] as const).map((k) => {
                const on = k === logList;
                return (
                  <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setLogList(k)} hitSlop={8} style={({ pressed }) => [styles.pickWord, pressed && pressedStyle]}>
                    <Text role="boxTitle" tone={on ? "ink" : "muted"}>
                      {label(k)}
                    </Text>
                    {on && total !== null ? (
                      <Text role="boxTitle" tone="muted" style={styles.num}>
                        {total.toLocaleString("en-US")}
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          )}
          {customer ? (
            <FilterBanner
              sentence={t("views.filtered", { name: events[0]?.person.name ?? t("views.thisGuest") })}
              onClear={() => router.replace(monitorHref(placeId, "views") as Href)}
            />
          ) : null}
          {events.length === 0 ? (
            <MonitorEmpty text={customer ? t("views.emptyFiltered") : counted > 0 ? t("views.emptyPrivate") : t(logList === "likes" ? "views.emptyLikes" : "views.empty")} />
          ) : (
            <PhoneRows rows={events.map((e, i) => ({ e, i }))} describe={({ e, i }) => eventRow(e, i, tz, lng, t)} onOpen={({ e }) => setOpenId(eventId(e))} />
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

/** What only each of the three can say (the web's EngagementCharts without
 *  the bars, MESITA-7650): under its own word and coloured dot (grey seen,
 *  ink opened, pink liked), Views, where the card was seen; Opens, how many
 *  guests, how many came back, how many were signed out; Likes, how many
 *  opens became one. */
function EngagementRows({ data, t }: { data: PlaceViews; t: BusinessT }) {
  const a = data.analytics;
  const src = data.sources;
  const opens = a?.views ?? data.views ?? 0;
  const groups: { key: string; label: string; dot: string; rows: EngagementRow[] }[] = [
    {
      key: "views",
      label: t("common.label.views"),
      dot: colors.inkRing,
      rows: [
        { key: "home", label: t("monitor.label.home"), value: n(src?.home), note: t("monitor.note.home") },
        { key: "search", label: t("monitor.label.search"), value: n(src?.search), note: t("monitor.note.search") },
        // Memo's chat is closed (MESITA-7217): its row shows only where it has a count (Pato, 2026-12-28).
        ...(src?.memo ? [{ key: "memo", label: t("monitor.label.memo"), value: n(src.memo), note: t("monitor.note.memo") }] : []),
        { key: "social", label: t("monitor.label.social"), value: n(src?.social), note: t("monitor.note.social") },
      ],
    },
    {
      key: "clicks",
      label: t("common.label.clicks"),
      dot: colors.ink,
      rows: a
        ? [
            { key: "guests", label: t("monitor.label.guests"), value: count(a.viewers), note: t("monitor.note.guests") },
            { key: "back", label: t("monitor.label.cameBack"), value: count(a.returning), note: t("monitor.note.cameBack") },
            { key: "anon", label: t("monitor.label.anonymous"), value: count(a.anonymous), note: t("monitor.note.anonymous") },
          ]
        : [],
    },
    {
      key: "likes",
      label: t("monitor.label.likes"),
      dot: colors.reserve,
      rows: [{ key: "rate", label: t("monitor.label.likeRate"), value: opens > 0 ? `${Math.round((data.likes / opens) * 100)}%` : "—", note: t("monitor.note.likeRate") }],
    },
  ];
  return (
    <View style={styles.card}>
      {groups
        .filter((g) => g.rows.length)
        .map((g, i) => (
          <View key={g.key} style={i > 0 && styles.line}>
            <View style={styles.group} accessibilityRole="header">
              <View style={[styles.dot, { backgroundColor: g.dot }]} />
              <Text role="rowStrong">{g.label}</Text>
            </View>
            {g.rows.map((r) => (
              <View key={r.key} style={[styles.row, styles.line]} accessible accessibilityLabel={`${r.label}: ${r.value}`}>
                <RowWords label={r.label} note={r.note} />
                <Text role="rowValue">{r.value}</Text>
              </View>
            ))}
          </View>
        ))}
    </View>
  );
}

/** One event as the web's phone row (MESITA-6550/6551): "#code · when"
 *  under the name, Instagram as a line under it. */
function eventRow(e: ViewEvent, i: number, timezone: string, lng: string, t: BusinessT): PhoneRow {
  const ig = [e.person.handle ? `@${e.person.handle}` : null, e.person.followers > 0 ? followersShort(e.person.followers) : null].filter(Boolean).join(" · ");
  return {
    key: `${i}|${e.kind}|${e.at}`,
    face: <GuestAvatar photo={e.person.avatarUrl} instagram={e.person.instagram} size={32} />,
    faceWidth: 32,
    name: e.private ? t("views.privateUser") : e.person.name,
    quiet: !e.customer,
    sub: guestLine(e.customer, eventWhen(e, timezone, lng)),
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
      title={t(`views.title.${event.kind}`, { name: event.private ? t("views.privateUser") : event.person.name })}
      sub={[handle, eventWhen(event, timezone, lng)].filter(Boolean).join(" · ")}
      lines={
        g
          ? [
              { label: "Liked", value: g.saved ? "Yes" : "—" },
                { label: "Bills", value: String(g.visits) },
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
          {t(event.private ? "views.privateNote" : "views.signedOut")}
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
  group: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.md },
  dot: { width: 10, height: 10, borderRadius: 5 },
  pick: { flexDirection: "row", alignItems: "center", gap: space.xl, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.md },
  pickWord: { flexDirection: "row", alignItems: "baseline", gap: space.sm, minHeight: 28 },
  num: { fontVariant: ["tabular-nums"] },
  words: { flex: 1, minWidth: 0, gap: 2 },
  missing: { borderWidth: 1, borderStyle: "dashed", borderColor: colors.border, borderRadius: radius["2xl"], paddingHorizontal: space.lg, paddingVertical: space.md },
  bones: { gap: space.sm },
  bone: { height: 20, borderRadius: radius.md },
});
