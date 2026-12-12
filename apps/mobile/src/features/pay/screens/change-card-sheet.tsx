import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { useRef, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { EdgeError } from "@/lib/edge";
import { useT } from "@/lib/i18n/useT";
import { toast } from "@/lib/toast";
import { colors, pressedStyle, radius, space } from "@/theme";

import { runCardCheck } from "../bank-check";
import { BID_CARD_REFUSAL, BIDS_KEY, cardActionOf, changeBidCard, type Bid } from "../bids";
import { cardTitle, type MethodCard } from "../method";

/** CHANGE CARD ON A LIVE BID (MESITA-6762; Pato, 2026-12-11): the bid stays
 *  live and keeps its card until the new one's bank approves it for MX$0. A
 *  refused card is greyed out and nothing on the bid moves. Mounted only
 *  while open, so it starts clean each time. */
export function ChangeCardSheet({
  bid,
  cards,
  onAddCard,
  onChanged,
  onClose,
}: {
  bid: Bid;
  cards: MethodCard[];
  onAddCard: () => void;
  onChanged: (cardId: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const [picked, setPicked] = useState<string | null>(null);
  const [declined, setDeclined] = useState<string[]>([]);
  const [said, setSaid] = useState<string | null>(null);
  // One request id per try: a retry after a lost answer is the same check.
  const requestId = useRef(Crypto.randomUUID());
  const current = cards.find((c) => c.id === bid.card_pm_id) ?? null;
  const next = cards.find((c) => c.id === picked) ?? null;

  const change = useMutation({
    mutationFn: async (cardId: string) => {
      const once = () => changeBidCard({ requestId: requestId.current, bidId: bid.id, cardId });
      try {
        await once();
      } catch (err) {
        // A bank that wants the guest gets its check here, then the same
        // change is asked again; the server reads the result from Stripe.
        const step = cardActionOf(err);
        if (!step) throw err;
        await runCardCheck(step).catch(() => {
          throw err;
        });
        await once();
      }
    },
    onSuccess: (_, cardId) => onChanged(cardId),
    onError: (err, cardId) => {
      const code = err instanceof EdgeError ? err.code : "";
      if (err instanceof EdgeError && err.kind === "refusal") requestId.current = Crypto.randomUUID();
      if (code === "not_live" || code === "not_found") {
        // A place took it or it ended: the screen behind says which.
        toast(t("bids.card.notLive"));
        void client.invalidateQueries({ queryKey: BIDS_KEY });
        onClose();
        return;
      }
      if (code === "card_declined") {
        setDeclined((prev) => [...prev, cardId]);
        setPicked(null);
      }
      setSaid(t(BID_CARD_REFUSAL[code] ?? "bids.card.failed"));
    },
  });
  const busy = change.isPending;
  const close = () => {
    if (!busy) onClose();
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={close}>
      <View style={styles.scrim}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + space.sm }]} accessibilityViewIsModal>
          <View style={styles.grab} />
          <View style={styles.head}>
            <Text role="title" style={styles.grow}>{t("bids.card.title")}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close} disabled={busy} style={({ pressed }) => [styles.close, pressed && pressedStyle]}>
              <Icon strokeWidth={2.25} name="x" size={20} />
            </Pressable>
          </View>
          <Text role="small" tone="muted">{t("bids.card.keeps", { card: current ? cardTitle(current) : t("bids.card.saved") })}</Text>
          <ScrollView style={styles.list} accessibilityRole="radiogroup">
            {cards.map((card) => {
              const isCurrent = card.id === bid.card_pm_id;
              const isDeclined = declined.includes(card.id);
              const on = card.id === picked;
              const off = busy || isCurrent || isDeclined;
              return (
                <Pressable
                  key={card.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on, disabled: off }}
                  disabled={off}
                  onPress={() => {
                    setSaid(null);
                    setPicked(card.id);
                  }}
                  style={({ pressed }) => [styles.row, pressed && pressedStyle]}
                >
                  <Icon strokeWidth={2.25} name="card" size={20} color={isCurrent || isDeclined ? colors.muted : colors.ink} />
                  <View style={styles.grow}>
                    <Text role="label" tone={isCurrent || isDeclined ? "muted" : "ink"}>{cardTitle(card)}</Text>
                    {isCurrent ? <Text role="small" tone="muted">{t("bids.card.current")}</Text> : null}
                    {isDeclined ? <Text role="small" tone="danger">{t("bids.card.declined")}</Text> : null}
                  </View>
                  {isCurrent || isDeclined ? null : (
                    <View style={[styles.tick, on && styles.tickOn]}>{on ? <Icon strokeWidth={3} name="check" size={14} color={colors.onBid} /> : null}</View>
                  )}
                </Pressable>
              );
            })}
            <Pressable accessibilityRole="button" disabled={busy} onPress={onAddCard} style={({ pressed }) => [styles.row, styles.last, pressed && pressedStyle]}>
              <Icon strokeWidth={2.25} name="plus" size={20} />
              <Text role="label">{t("bids.addCard")}</Text>
            </Pressable>
          </ScrollView>
          {said ? <Text role="small" tone="danger" accessibilityLiveRegion="polite">{said}</Text> : null}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !next || busy, busy }}
            disabled={!next || busy}
            onPress={() => {
              setSaid(null);
              if (next) change.mutate(next.id);
            }}
            style={({ pressed }) => [styles.use, next ? styles.useOn : null, pressed && pressedStyle]}
          >
            <Text role="strong" tone={next ? "onBid" : "muted"}>
              {busy ? t("bids.card.checking") : next ? t("bids.card.use", { card: cardTitle(next) }) : t("bids.card.pick")}
            </Text>
          </Pressable>
          <Text role="small" tone="muted" style={styles.foot}>{t("bids.card.free")}</Text>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: "flex-end", backgroundColor: colors.scoreScrim },
  sheet: { maxHeight: "85%", backgroundColor: colors.paper, borderTopLeftRadius: radius["2xl"], borderTopRightRadius: radius["2xl"], paddingHorizontal: space.lg, gap: space.md },
  grab: { alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border, marginTop: space.sm },
  head: { flexDirection: "row", alignItems: "center", gap: space.md },
  grow: { flex: 1 },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  list: { flexGrow: 0, borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 60, paddingHorizontal: space.lg, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  last: { borderBottomWidth: 0 },
  tick: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  tickOn: { backgroundColor: colors.bid, borderColor: colors.bid },
  use: { height: 52, borderRadius: radius.xl, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  useOn: { backgroundColor: colors.bid },
  foot: { textAlign: "center" },
});
