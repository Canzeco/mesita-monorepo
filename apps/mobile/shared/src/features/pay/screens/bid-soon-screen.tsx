import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { toast } from "@/lib/toast";
import { colors, disabledOpacity, pressedStyle, radius, space } from "@/theme";

import { BID_INTEREST_KEY, readBidInterest, saveBidInterest } from "../bids";

/** BID CREDITS IS COMING SOON (MESITA-6839): what a bid is, in a title and three
 *  short paragraphs on one example, the highest amount (Pato, MESITA-7266;
 *  MESITA-7259: no auction lesson, no bars, no
 *  steps; it never says when the bonus lands), since bids are off at launch.
 *  Its foot asks one thing (MESITA-7224): Tell me when it's ready saves the
 *  guest once, so the count says who wants bids; once saved it says so and
 *  Got it returns. */
export function BidSoonScreen({ onDone }: { onDone: () => void }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const interest = useQuery({ queryKey: BID_INTEREST_KEY, queryFn: ({ signal }) => readBidInterest(signal) });
  const tell = useMutation({
    mutationFn: saveBidInterest,
    onSuccess: (saved) => client.setQueryData(BID_INTEREST_KEY, saved),
    onError: () => toast(t("bids.soon.tellFailed")),
  });
  const told = interest.data === true;
  // A read that failed still offers the button: a second save changes nothing.
  const waiting = interest.isPending || tell.isPending;
  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.head}>
          <View style={styles.pill}>
            <Text role="button" tone="onBid">{t("bids.soon.soon")}</Text>
          </View>
          <Text role="title" accessibilityRole="header">{t("bids.soon.title")}</Text>
          <Text role="body">{t("bids.soon.how")}</Text>
          <Text role="body">{t("bids.soon.bonus")}</Text>
          <Text role="body">{t("bids.soon.free")}</Text>
        </View>
      </ScrollView>
      <View style={[styles.foot, { paddingBottom: insets.bottom + space.md }]}>
        {told ? <Text role="small" tone="muted" style={styles.told} accessibilityLiveRegion="polite">{t("bids.soon.told")}</Text> : null}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: waiting, busy: tell.isPending }}
          disabled={waiting}
          onPress={told ? onDone : () => tell.mutate()}
          style={({ pressed }) => [styles.done, pressed && pressedStyle, waiting && { opacity: disabledOpacity }]}
        >
          <Text role="payLine" tone="onBid">{t(told ? "bids.soon.gotIt" : "bids.soon.tell")}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg },
  head: { gap: space.md, alignItems: "flex-start" },
  pill: { paddingHorizontal: space.md, paddingVertical: space.xs, borderRadius: radius.full, backgroundColor: colors.bid },
  foot: { paddingHorizontal: space.lg, paddingTop: space.md, backgroundColor: colors.paper, borderTopWidth: 1, borderTopColor: colors.border },
  told: { textAlign: "center", marginBottom: space.sm },
  done: { height: 48, borderRadius: radius.full, alignItems: "center", justifyContent: "center", backgroundColor: colors.bid },
});
