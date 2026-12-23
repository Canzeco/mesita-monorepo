import type { ReactNode } from "react";
import { useLocalSearchParams } from "expo-router";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { EdgeError } from "@/lib/edge";
import { useErrorCopy } from "@/lib/error-copy";
import { businessColors as colors, disabledOpacity, radius, space } from "@/theme";

import { ACTIVITY_META, TAB_META, type PlaceTab } from "../access/menu";
import type { BusinessT } from "../access/words";
import { PageHead } from "../components/page-head";
import { PeriodPill, useActivitySubPages } from "../components/activity-head";
import { CurrencyMissing } from "./api";

/** One of Activity's sub-pages (MESITA-6782, MESITA-7147): the wine header,
 *  Activity with the sub-page's one line and its action; its period and its
 *  sub-pages in the header; then the body; bones while it loads; the owner-only card, a currency still being
 *  updated, or "These didn't load." with Try again. Pulls to refresh. `above`
 *  sits over the body and stays through its loading and its errors. */
export function MonitorPage({
  tab,
  t,
  action,
  pending,
  error,
  refreshing,
  onRefresh,
  above,
  noPeriod = false,
  children,
}: {
  tab: PlaceTab;
  t: BusinessT;
  action?: ReactNode;
  pending: boolean;
  error: unknown;
  refreshing: boolean;
  onRefresh: () => void;
  above?: ReactNode;
  /** The list ignores the period, so its header does not offer one. */
  noPeriod?: boolean;
  children?: ReactNode;
}) {
  const { placeId } = useLocalSearchParams<{ placeId: string }>();
  const subPages = useActivitySubPages(placeId, tab);
  const said = useErrorCopy(error instanceof CurrencyMissing ? null : error);
  let body: ReactNode = children;
  if (pending) {
    body = (
      <View style={styles.gap}>
        <Skeleton style={styles.boneStats} />
        <Skeleton style={styles.boneList} />
      </View>
    );
  } else if (error instanceof EdgeError && error.code === "owner_only") {
    body = <EmptyState icon="lock" title={t("monitor.ownerOnlyTitle")} message={t("monitor.ownerOnlyBody")} />;
  } else if (error instanceof EdgeError && error.code === "viewer_only") {
    // MESITA-6944: a viewer sees views and visits; the rest says so.
    body = <EmptyState icon="lock" title={t("monitor.viewerOnlyTitle")} message={t("monitor.viewerOnlyBody")} />;
  } else if (error instanceof CurrencyMissing) {
    body = <EmptyState icon="rotate-cw" title={t("monitor.failedTitle")} message={t("monitor.currencyMissing")} action={{ label: "Try again", onPress: onRefresh }} />;
  } else if (error) {
    body = <ErrorState title={t("monitor.failedTitle")} message={said.message} offline={said.offline} requestId={said.requestId} onRetry={onRefresh} />;
  }
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
      <PageHead
        title={ACTIVITY_META.label}
        sub={t(`tabs.${TAB_META[tab].line}`)}
        subPages={subPages}
        right={
          <>
            {noPeriod ? null : <PeriodPill />}
            {action}
          </>
        }
      />
      {above}
      {body}
    </ScrollView>
  );
}

/** The card a Monitor list sits in. */
export function MonitorCard({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

/** The table card's top (web TableHead, MESITA-6549): its title and how
 *  many rows there are; no count while it is not known. */
export function TableHead({ title, total }: { title: string; total: number | null }) {
  return (
    <View style={styles.head}>
      <Text role="boxTitle" accessibilityRole="header">
        {title}
      </Text>
      {total !== null ? (
        <Text role="boxTitle" tone="muted" style={styles.num}>
          {total.toLocaleString("en-US")}
        </Text>
      ) : null}
    </View>
  );
}

/** The table card's bottom (web TableFoot, MESITA-6549): "Showing N of M"
 *  (or "Showing N") on the left and Older on the right while older rows are
 *  left; a failed Older's sentence sits above it. Nothing under an empty
 *  list. */
export function TableFoot({
  t,
  shown,
  total,
  more,
  busy,
  error,
  onOlder,
}: {
  t: BusinessT;
  shown: number;
  total: number | null;
  more: boolean;
  busy: boolean;
  error?: string | null;
  onOlder: () => void;
}) {
  if (shown === 0 && !error) return null;
  const n = shown.toLocaleString("en-US");
  return (
    <View>
      {error ? (
        <View style={styles.error} accessibilityRole="alert">
          <Text role="small" tone="danger">
            {error}
          </Text>
        </View>
      ) : null}
      <View style={styles.foot}>
        <Text role="small" tone="muted" style={[styles.shown, styles.num]}>
          {total !== null ? t("monitor.shown", { n, m: total.toLocaleString("en-US") }) : t("monitor.shownSome", { n })}
        </Text>
        {more ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ busy, disabled: busy }}
            disabled={busy}
            onPress={onOlder}
            hitSlop={4}
            style={({ pressed }) => [styles.older, (pressed || busy) && styles.dim]}
          >
            <Text role="label" tone="muted">
              {busy ? "Loading…" : "Older"}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** An empty list's one line; `action` leads to where the list starts. */
export function MonitorEmpty({ text, action }: { text: string; action?: ReactNode }) {
  return (
    <View style={styles.empty}>
      <Text role="small" tone="muted" style={styles.center}>
        {text}
      </Text>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.lg },
  gap: { gap: space.lg },
  boneStats: { height: 200, borderRadius: radius["2xl"] },
  boneList: { height: 320, borderRadius: radius["2xl"] },
  card: { borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, overflow: "hidden" },
  empty: { alignItems: "center", gap: space.md, paddingHorizontal: 20, paddingVertical: space.xxl },
  center: { textAlign: "center" },
  head: { flexDirection: "row", alignItems: "baseline", gap: space.sm, paddingHorizontal: space.lg, paddingTop: 18, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: colors.hairline },
  foot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, minHeight: 44, paddingLeft: space.lg, paddingRight: space.sm, paddingVertical: 6, borderTopWidth: 1, borderTopColor: colors.hairline },
  shown: { flexShrink: 1 },
  num: { fontVariant: ["tabular-nums"] },
  older: { minHeight: 44, justifyContent: "center", paddingHorizontal: space.md, borderRadius: radius.md },
  dim: { opacity: disabledOpacity },
  error: { marginHorizontal: 20, marginVertical: space.md, padding: space.md, borderRadius: 12, backgroundColor: colors.dangerSoft },
});
