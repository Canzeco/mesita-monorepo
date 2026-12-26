import { useInfiniteQuery } from "@tanstack/react-query";
import { Redirect, useRouter, type Href } from "expo-router";
import { StyleSheet, View } from "react-native";

import { GuestAvatar, type StatusTone } from "@/components/badges";
import { useSession } from "@/features/auth";
import { DEFAULT_PLACE_TZ } from "@/generated/shared/lib/place-time";

import { placeHref, rewardsHref } from "../access/menu";
import { useBusinessIdentity, useCapabilities } from "../access/queries";
import { useBusinessLng, useBusinessT, type BusinessT } from "../access/words";
import { Pill } from "../components/pill";
import { ExportButton } from "../monitor/export-button";
import { knownTotal, when } from "../monitor/model";
import { MonitorCard, MonitorEmpty, MonitorPage, TableFoot, TableHead } from "../monitor/monitor-page";
import { usePeriod } from "../monitor/period";
import { PhoneRows, type PhoneRow } from "../monitor/phone-rows";
import { listRewardEvents, type RewardEventRow } from "../rewards/api";

const TONE: Record<RewardEventRow["event"], StatusTone> = { joined: "blue", visit: "grey", given: "green" };

/** The card's stamps and rewards (the web's RewardEventsList, MESITA-7750):
 *  what happened on the guests' visits cards, one row per event. The row says
 *  everything there is, so it opens nothing. Its own read, so it sits on
 *  Visits under the bills (MESITA-8036) and never waits on them. */
export function RewardEventsCard({ placeId }: { placeId: string }) {
  const router = useRouter();
  const { guestId } = useSession();
  const languageOn = useBusinessIdentity().data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  const lng = useBusinessLng(languageOn);
  const period = usePeriod();
  const list = useRewardEvents(placeId, guestId, period);
  const first = list.data?.pages[0];
  if (!first) return null;
  const rows = list.data?.pages.flatMap((p) => p.rows) ?? [];
  const tz = first.timezone ?? DEFAULT_PLACE_TZ;
  const total = knownTotal(first.total ?? null, rows.length, Boolean(list.hasNextPage));
  return (
    <>
      <View style={styles.export}>
        <ExportButton placeId={placeId} kind="reward-events" filter={{ id: null, customer: null }} name="rewards" timezone={tz} />
      </View>
      <MonitorCard>
        <TableHead title={t("tabs.label.stamps")} total={total} />
        {rows.length === 0 ? (
          <MonitorEmpty
            text={t(period === "all" ? "rewards.eventsEmpty" : "rewards.eventsEmptyPeriod")}
            action={<Pill label={t("rewards.label.openRewards")} onPress={() => router.push(rewardsHref(placeId, "card") as Href)} />}
          />
        ) : (
          <PhoneRows rows={rows} describe={(r) => eventRow(r, tz, lng, t)} />
        )}
        <TableFoot
          t={t}
          shown={rows.length}
          total={total}
          more={Boolean(list.hasNextPage)}
          busy={list.isFetchingNextPage}
          error={list.isError ? (list.error?.message ?? null) : null}
          onOlder={() => void list.fetchNextPage()}
        />
      </MonitorCard>
    </>
  );
}

function useRewardEvents(placeId: string, guestId: string | null | undefined, period: ReturnType<typeof usePeriod>) {
  return useInfiniteQuery({
    queryKey: ["business", "reward-events", guestId, placeId, period],
    queryFn: ({ pageParam }) => listRewardEvents(placeId, pageParam, period),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.next ?? undefined,
  });
}

/** ACTIVITY › VISITS at a place with the card and no payments: the stamps
 *  alone. Where bills are on, they are on the bills' page, and this address
 *  goes there (MESITA-8036). */
export function RewardEventsScreen({ placeId }: { placeId: string }) {
  const { guestId } = useSession();
  const languageOn = useBusinessIdentity().data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  const period = usePeriod();
  const billsOn = useCapabilities(placeId).payments;
  const list = useRewardEvents(placeId, guestId, period);
  if (billsOn) return <Redirect href={placeHref(placeId, "bills") as Href} />;
  return (
    <MonitorPage
      tab="reward-events"
      t={t}
      pending={list.isPending}
      // A failed re-read keeps the rows already here.
      error={list.data ? null : list.error}
      refreshing={list.isRefetching && !list.isFetchingNextPage}
      onRefresh={() => void list.refetch()}
    >
      <RewardEventsCard placeId={placeId} />
    </MonitorPage>
  );
}

/** One event as the web's phone row: the guest, when under the name; the
 *  card's count and what happened on the right. */
function eventRow(r: RewardEventRow, timezone: string, lng: string, t: BusinessT): PhoneRow {
  return {
    key: String(r.id),
    face: <GuestAvatar photo={null} size={28} />,
    name: r.name ?? "Guest",
    sub: when(r.at, timezone, lng),
    main: t("rewards.short", { n: r.visits, total: r.visits_to_fill }),
    status: { label: t(`rewards.event.${r.event}`), tone: TONE[r.event] },
  };
}

const styles = StyleSheet.create({ export: { alignItems: "flex-end" } });
