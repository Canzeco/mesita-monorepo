import { useInfiniteQuery } from "@tanstack/react-query";
import { StyleSheet, View } from "react-native";

import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { space } from "@/theme";

import type { BusinessT } from "../access/words";
import { Pill } from "../components/pill";
import { ErrorLine, FreeRow, PlainCard } from "../components/settings-card";
import { day } from "../monitor/model";
import { TableFoot } from "../monitor/monitor-page";
import { listRewardMembers, rewardsError } from "./api";

/** The members' key, for the page's pull to refresh. */
export const membersKey = (guestId: string | null, placeId: string) => ["business", "rewards-members", guestId, placeId] as const;

/** Who has the card (the web's MembersCard, MESITA-7708), last visit first,
 *  100 a page. */
export function MembersCard({ placeId, t, lng, onQr }: { placeId: string; t: BusinessT; lng: string; onQr: () => void }) {
  const { guestId } = useSession();
  const list = useInfiniteQuery({
    queryKey: membersKey(guestId, placeId),
    queryFn: ({ pageParam, signal }) => listRewardMembers(placeId, pageParam, signal),
    initialPageParam: 0,
    getNextPageParam: (last) => last.next_offset ?? undefined,
  });
  // A guest whose visit was counted meanwhile moved up a page: one row each.
  const rows = [...new Map((list.data?.pages.flatMap((p) => p.members) ?? []).map((m) => [m.id, m])).values()];
  return (
    <PlainCard title={t("rewards.label.members")} sub={t("rewards.membersSub")}>
      {!list.data ? (
        <FreeRow style={styles.wait}>
          {list.isError ? (
            <>
              <Text role="strong">{t("rewards.membersError")}</Text>
              <ErrorLine text={rewardsError(t, list.error)} />
              <View style={styles.start}>
                <Pill label={t("common.label.tryAgain")} onPress={() => void list.refetch()} />
              </View>
            </>
          ) : (
            <Text role="small" tone="muted">
              {t("common.label.loading")}
            </Text>
          )}
        </FreeRow>
      ) : rows.length === 0 ? (
        <FreeRow style={styles.empty}>
          <Text role="small" tone="muted" style={styles.center}>
            {t("rewards.noMembers")}
          </Text>
          <Pill label={t("rewards.label.openQr")} onPress={onQr} />
        </FreeRow>
      ) : (
        <>
          {rows.map((m) => (
            <FreeRow key={m.id} style={styles.row}>
              <View style={styles.who}>
                <Text role="rowStrong">{m.name || t("rewards.guest")}</Text>
                <Text role="voucherNote" tone="muted">
                  {/* The day is already the place's own, so it is printed as it is. */}
                  {m.last_visit_day ? t("rewards.lastVisit", { day: day(m.last_visit_day, "UTC", lng) }) : t("rewards.noVisit")}
                </Text>
              </View>
              <View style={styles.end}>
                {m.full ? <StatusBox status={{ label: t("rewards.label.full"), tone: "green" }} /> : null}
                <Text role="rowText" style={styles.num}>
                  {t("rewards.short", { n: m.visits, total: m.visits_to_fill })}
                </Text>
              </View>
            </FreeRow>
          ))}
          <TableFoot
            t={t}
            shown={rows.length}
            total={list.hasNextPage ? null : rows.length}
            more={list.hasNextPage}
            busy={list.isFetchingNextPage}
            error={list.isFetchNextPageError ? rewardsError(t, list.error) : null}
            onOlder={() => void list.fetchNextPage()}
          />
        </>
      )}
    </PlainCard>
  );
}

const styles = StyleSheet.create({
  wait: { gap: space.md },
  start: { flexDirection: "row" },
  empty: { alignItems: "center", gap: space.lg, paddingVertical: space.xl },
  center: { textAlign: "center" },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.lg },
  who: { flex: 1, minWidth: 0, gap: 2 },
  end: { flexShrink: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: space.md },
  num: { fontVariant: ["tabular-nums"] },
});
