import { useQuery } from "@tanstack/react-query";
import { Pressable, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { EdgeError } from "@/lib/edge";
import { useLocale, useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import { SETTLING_READ_MS, walletQuery } from "../api";
import { MyPlaceActions } from "../components/card-actions";
import { CardFace, CardPanel } from "../components/card-face";
import { PoweredBy } from "../components/powered-by";
import { cardNote, myPlacesQuery, type MyPlace } from "../my-places";

// MESITA MINI'S FIRST PAGE (MESITA-8063): the guest's own cards, last used
// first, one over the other so each shows its name and the front one whole.
// One card stands open with what can be done there. A read that failed never
// reads as an empty wallet: that would look like lost money.

/** How much of a covered card shows: its place's row. */
const NAME_ROW = 72;

export function MyWalletScreen({ billPlaceId, onAdd, onOtherSignIn, go }: {
  /** The place of an open bill (features/pay reads it), or null. */
  billPlaceId: string | null;
  onAdd: () => void;
  onOtherSignIn: () => void;
  go: (path: string) => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const places = useQuery(myPlacesQuery);
  const confirming = useQuery({
    ...walletQuery((read) => ({ settling: read.settling === true, places: read.purchases.filter((p) => p.ticket_status !== "failed").map((p) => p.place_id) })),
    refetchInterval: (query) => (query.state.data?.settling === true ? SETTLING_READ_MS : false),
  });
  const faceOf = (place: MyPlace, i: number) => (
    <Face place={place} ground={i} bill={place.place_id === billPlaceId} confirming={confirming.data?.places.includes(place.place_id) === true} />
  );
  const open = (place: MyPlace) => go(`/wallet/place/${encodeURIComponent(place.place_id)}`);
  const rows = places.data;
  return (
    <View style={styles.page}>
      <View style={[styles.band, { paddingTop: insets.top }]}>
        <View accessible accessibilityRole="header" accessibilityLabel={t("pay.mini.title")} style={styles.words}>
          <Text role="wordmark" tone="ink">Mesita</Text>
          <Text role="wordmark" tone="muted">{t("pay.mini.wallet")}</Text>
        </View>
      </View>
      {!rows && places.isError ? (
        <ErrorState
          title={t("pay.mini.loadFailed")}
          message={t("pay.mini.creditsSafe")}
          offline={places.error instanceof EdgeError && places.error.kind === "network"}
          onRetry={() => void places.refetch()}
        />
      ) : rows?.length === 0 ? (
        <View style={styles.flex}>
          <EmptyState icon="qr" title={t("pay.mini.emptyTitle")} message={t("pay.mini.emptyLine")} action={{ label: t("pay.mini.scan"), onPress: onAdd }} />
          <Button kind="quiet" label={t("pay.mini.otherSignIn")} onPress={onOtherSignIn} />
          <PoweredBy />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={places.isRefetching} onRefresh={() => void places.refetch()} tintColor={colors.muted} />}
        >
          {rows && places.isError ? <LastUpdated at={places.dataUpdatedAt} /> : null}
          {!rows ? (
            <Skeleton style={styles.bone} />
          ) : rows.length === 1 ? (
            <CardPanel>
              <Pressable accessibilityRole="button" accessibilityLabel={rows[0].name ?? ""} onPress={() => open(rows[0])} style={({ pressed }) => pressed && pressedStyle}>
                {faceOf(rows[0], 0)}
              </Pressable>
              <MyPlaceActions place={rows[0]} go={go} />
            </CardPanel>
          ) : (
            <Deck>
              {rows.map((place, i) => (
                <Pressable key={place.place_id} accessibilityRole="button" onPress={() => open(place)} style={({ pressed }) => pressed && pressedStyle}>
                  {faceOf(place, i)}
                </Pressable>
              ))}
            </Deck>
          )}
          <Button label={t("pay.addPlace")} icon="plus" onPress={onAdd} />
          <Text role="small" tone="muted" style={styles.centered}>{t("pay.mini.onlyYours")}</Text>
          <View style={styles.flex} />
          <PoweredBy />
        </ScrollView>
      )}
    </View>
  );
}

function Deck({ children }: { children: React.ReactNode[] }) {
  const { width } = useWindowDimensions();
  const height = (width - space.lg * 2) / 1.586;
  return (
    <View>
      {children.map((child, i) => (
        <View key={i} style={[styles.inDeck, i > 0 && { marginTop: NAME_ROW - height }]}>{child}</View>
      ))}
    </View>
  );
}

function Face({ place, ground, bill, confirming }: { place: MyPlace; ground: number; bill: boolean; confirming: boolean }) {
  const t = useT();
  const name = place.name ?? t("pay.label.aMesitaPlace");
  const amount = moneyLabel(place.credits_cents, place.currency);
  const note = cardNote(place, { bill, confirming });
  const said = note ? t(note.key, note.cents === null ? {} : { amount: moneyLabel(note.cents, place.currency) }) : null;
  return (
    <CardFace
      card={{ name, photo: place.photo_url }}
      amount={amount}
      pill={said ? { icon: place.card_owed && !bill ? "gift" : "clock", text: said } : null}
      label={`${t("pay.card.label", { place: name, amount })}${said ? `, ${said}` : ""}`}
      ground={ground}
    />
  );
}

/** The cards shown are the last ones read. */
function LastUpdated({ at }: { at: number }) {
  const t = useT();
  const locale = useLocale();
  return <Text role="small" tone="muted" style={styles.centered}>{t("pay.mini.lastUpdated", { time: new Date(at).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" }) })}</Text>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  centered: { textAlign: "center" },
  page: { flex: 1, backgroundColor: colors.paper },
  band: { backgroundColor: colors.paper, borderBottomWidth: 1, borderColor: colors.hairline },
  words: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.lg },
  content: { flexGrow: 1, padding: space.lg, gap: space.lg },
  // The card behind ends in a line of white, so two of one color never join.
  inDeck: { borderRadius: radius.panel, borderTopWidth: 2, borderColor: colors.paper },
  bone: { width: "100%", aspectRatio: 1.586, borderRadius: radius.panel },
});
