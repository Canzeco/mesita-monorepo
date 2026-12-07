import { useQuery } from "@tanstack/react-query";
import { Pressable, ScrollView, StyleSheet } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, pressedStyle, space } from "@/theme";

import { walletQuery } from "@/features/wallet";

import { refundsFrom } from "../hub";
import { useT } from "@/lib/i18n/useT";
import { guestTag } from "@/lib/i18n/date-tag";

/** Money the wallet says was returned; a row opens its ticket. */
export function RefundsScreen({ onOpen }: { onOpen?: (placeId: string, entryKey: string) => void }) {
  const query = useQuery(walletQuery(refundsFrom));
  const t = useT();
  const copy = useErrorCopy(query.error);
  if (query.isPending) return <Skeleton style={styles.fill} />;
  if (query.isError) return <ErrorState title={t("me.refunds.loadFailed")} message={t("me.refunds.checkConnection")} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  if (query.data.length === 0) {
    return (
      <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
        <Text role="body">{t("tickets.empty.refunds")}</Text>
      </ScrollView>
    );
  }
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
      {query.data.map((row) => {
        const date = new Date(row.when);
        const when = Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(guestTag(), { month: "short", day: "numeric", year: "numeric" });
        const words = [row.place, row.amount, when].filter(Boolean).join(" · ");
        // A row opens its ticket, the web's creditEntryHref; one without a
        // place to read it from stays plain.
        if (!row.placeId || !onOpen) return <Text key={row.id} role="body">{words}</Text>;
        return (
          <Pressable
            key={row.id}
            accessibilityRole="button"
            accessibilityLabel={words}
            onPress={() => onOpen(row.placeId, row.entryKey)}
            style={({ pressed }) => [styles.row, pressed && pressedStyle]}
          >
            <Text role="body" style={styles.grow}>{words}</Text>
            <Icon strokeWidth={2.25} name="chevron-right" size={16} color={colors.muted} />
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  page: { padding: space.lg, gap: space.md },
  row: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: space.sm },
  grow: { flex: 1 },
});
