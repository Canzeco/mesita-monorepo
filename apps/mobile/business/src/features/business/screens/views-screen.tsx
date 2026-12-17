import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { usePeriod } from "../monitor/period";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { GuestAvatar, type StatusTone } from "@/components/badges";
import { DetailSheet } from "@/components/detail-sheet";
import { FilterBanner } from "@/components/filter-banner";
import { Skeleton } from "@/components/skeleton";
import { StatGrid } from "@/components/stat-grid";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { useLocale } from "@/lib/i18n/useT";
import { openExternal } from "@/lib/open-external";
import { businessColors as colors, radius, space } from "@/theme";

import { useBusinessIdentity } from "../access/queries";
import { useBusinessT, type BusinessT } from "../access/words";
import { getPlaceViews, listCustomers, listViewsLog, type ViewEvent, type ViewsList } from "../monitor/api";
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

/** ACTIVITY › VIEWS and LIKES (web views/page.tsx, likes/page.tsx + ViewsLog):
 *  the numbers, then who viewed or shared the place, or who liked it
 *  (MESITA-7262, Pato: "divide views and likes"); Views' ?customer= shows one
 *  guest. */
export function ViewsScreen({ placeId, list, customer: customerRaw }: { placeId: string; list: ViewsList; customer?: string }) {
  const customer = customerParam(customerRaw);
  const router = useRouter();
  const { guestId } = useSession();
  const languageOn = useBusinessIdentity().data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  const locale = useLocale();
  const lng = languageOn ? locale : "en";
  // MESITA-6754: the totals, analytics and log follow the period.
  const period = usePeriod();
  const summary = useQuery({ queryKey: ["business", "views", guestId, placeId, period], queryFn: () => getPlaceViews(placeId, period), enabled: !customer });
  const log = useInfiniteQuery({
    queryKey: ["business", "views-log", list, guestId, placeId, customer, period],
    queryFn: ({ pageParam }) => listViewsLog(placeId, list, customer, pageParam, period),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next ?? undefined,
  });
  const events = log.data?.pages.flatMap((p) => p.events) ?? [];
  // The log carries no count: the whole number is known once nothing older is left.
  const total = knownTotal(null, events.length, Boolean(log.hasNextPage));
  const tz = summary.data?.timezone ?? "America/Mexico_City";
  const [openId, setOpenId] = useState<string | null>(null);
  const open = openId ? events.find((e) => eventId(e) === openId) : undefined;
  const s = summary.data;
  const a = s?.analytics ?? (s ? { views: s.views, anonymous: 0, viewers: 0, returning: 0, views7d: 0, views30d: 0, viewers30d: 0 } : null);

  return (
    <MonitorPage
      tab={list}
      t={t}
      action={<ExportButton placeId={placeId} kind={list} filter={{ id: null, customer }} name={list} timezone={tz} />}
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
              stats={
                list === "likes"
                  ? [
                      { label: "Likes", value: count(s.likes) },
                      { label: "Guests who viewed", value: count(a.viewers) },
                    ]
                  : [
                      { label: "Views", value: count(a.views), wide: true },
                      { label: "Guests who viewed", value: count(a.viewers) },
                      { label: "Shares", value: count(s.shares) },
                    ]
              }
            />
          ) : summary.isError ? (
            <View style={styles.missing} accessibilityRole="text">
              <Text role="small" tone="muted">
                {t("views.summaryError")}
              </Text>
            </View>
          ) : null}
          <MonitorCard>
            <TableHead title={list === "likes" ? "Likes" : "Views"} total={total} />
            {customer ? (
              <FilterBanner
                sentence={t("views.filtered", { name: events[0]?.person.name ?? t("views.thisGuest") })}
                onClear={() => router.replace(monitorHref(placeId, "views") as Href)}
              />
            ) : null}
            {events.length === 0 ? (
              <MonitorEmpty text={customer ? t("views.emptyFiltered") : t(list === "likes" ? "views.emptyLikes" : "views.empty")} />
            ) : (
              <PhoneRows rows={events.map((e, i) => ({ e, i }))} describe={({ e, i }) => eventRow(e, i, tz, lng, list)} onOpen={({ e }) => setOpenId(eventId(e))} />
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
        </>
      ) : null}
      {open ? <EventSheet placeId={placeId} event={open} t={t} timezone={tz} lng={lng} onClose={() => setOpenId(null)} onGo={(href) => router.push(href as Href)} /> : null}
    </MonitorPage>
  );
}

/** What happened, as the row's status box (web ViewsLog ACTION): a view
 *  grey, a like red, a share blue; the words stay English (column words). */
const ACTION: Record<ViewEvent["kind"], { label: string; tone: StatusTone }> = {
  viewed: { label: "Viewed", tone: "grey" },
  saved: { label: "Liked", tone: "red" },
  shared: { label: "Shared", tone: "blue" },
};

/** "1.2K", "15", "1.5M": the follower count without its word, for a line. */
const followersShort = (n: number) => (n < 1000 ? String(n) : n < 999_950 ? `${oneDecimal(n / 1000)}K` : `${oneDecimal(n / 1_000_000)}M`);

/** One event as the web's phone row (MESITA-6550/6551): "#code · when"
 *  under the name, what happened in its box on the right, Instagram as a
 *  line under it. */
function eventRow(e: ViewEvent, i: number, timezone: string, lng: string, list: ViewsList): PhoneRow {
  const ig = [e.person.handle ? `@${e.person.handle}` : null, e.person.followers > 0 ? followersShort(e.person.followers) : null].filter(Boolean).join(" · ");
  return {
    key: `${i}|${e.kind}|${e.at}`,
    face: <GuestAvatar photo={e.person.avatarUrl} instagram={e.person.instagram} size={32} />,
    faceWidth: 32,
    name: e.person.name,
    quiet: !e.customer,
    sub: guestLine(e.customer, when(e.at, timezone, lng)),
    // Every row of Likes is a like, so it says nothing more.
    ...(list === "views" ? { status: ACTION[e.kind] } : {}),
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
  bones: { gap: space.sm },
  bone: { height: 20, borderRadius: radius.md },
});
