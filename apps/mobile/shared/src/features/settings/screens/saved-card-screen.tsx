import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, ScrollView, StyleSheet } from "react-native";

import { PageLoading } from "@/components/page-loading";
import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, space } from "@/theme";

import { listCards, removeCard } from "../cards";
import { useT } from "@/lib/i18n/useT";

/** One saved card. Removing it detaches it. A card a pledge uses stays. */
export function SavedCardScreen({ id, onRemoved }: { id: string; onRemoved: () => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["cards"], queryFn: ({ signal }) => listCards(signal) });
  const copy = useErrorCopy(query.error);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  if (query.isPending) return <PageLoading />;
  if (query.isError) return <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  const card = query.data.cards.find((row) => row.id === id);
  // A card already gone: say so, with the way back to the card list.
  if (!card) {
    return <EmptyState icon="card" title={t("me.methods.refusal.not_found")} action={{ label: t("me.methods.backToCards"), onPress: onRemoved }} />;
  }
  const brand = card.brand ? card.brand.charAt(0).toUpperCase() + card.brand.slice(1) : t("app.label.card");
  const remove = () => {
    Alert.alert(t("me.methods.removeTitle", { card: `${brand} ···· ${card.last4}` }), t("me.methods.addAgain"), [
      { text: t("app.label.cancel"), style: "cancel" },
      {
        text: t("app.label.remove"),
        style: "destructive",
        onPress: () => {
          setBusy(true);
          setSaid(null);
          void removeCard(card.id)
            .then(async () => {
              await queryClient.invalidateQueries({ queryKey: ["cards"] });
              onRemoved();
            })
            .catch(() => {
              setSaid(t("me.methods.removeFailed"));
              setBusy(false);
            });
        },
      },
    ]);
  };
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.page}>
      <Text role="title">{`${brand} ···· ${card.last4}`}</Text>
      {card.exp ? <Text role="body">{t("me.methods.expires", { date: card.exp })}</Text> : null}
      <Text role="small" tone="muted">{t("me.methods.savedOn")}</Text>
      {said ? <Text role="small">{said}</Text> : null}
      <Button label={busy ? t("settings.label.removing") : t("settings.label.removeCard")} kind="danger" busy={busy} onPress={remove} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  page: { padding: space.lg, gap: space.md },
});
