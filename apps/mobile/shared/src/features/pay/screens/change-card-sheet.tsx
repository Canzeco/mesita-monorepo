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
import { buttonHeight, colors, disabledOpacity, pressedStyle, radius, space } from "@/theme";

import { runCardCheck } from "../bank-check";
import { BID_CARD_REFUSAL, BIDS_KEY, cardActionOf, changeBidCard, type Bid } from "../bids";
import { cardDots, type MethodCard } from "../method";

/** CHANGE CARD ON A LIVE BID (MESITA-6762; Pato, 2026-12-11): the bid stays
 *  live and keeps its card until the new one's bank approves it for MX$0. A
 *  refused card is greyed out and cannot be picked again, and nothing on the bid moves. Mounted only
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
  const client = useQueryClient();
  const [picked, setPicked] = useState<string | null>(null);
  const [declined, setDeclined] = useState<string[]>([]);
  const [said, setSaid] = useState<string | null>(null);
  // One request id per try: a retry after a lost answer is the same check.
  const requestId = useRef(Crypto.randomUUID());
  const current = cards.find((c) => c.id === bid.card_pm_id) ?? null;
  // The card already on the bid is no change.
  const next = cards.find((c) => c.id === picked && c.id !== bid.card_pm_id) ?? null;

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
    <CardSheet
      title={t("bids.card.title")}
      note={t("bids.card.keeps", { card: current ? cardDots(current) : t("bids.card.saved") })}
      cards={cards}
      picked={picked}
      current={bid.card_pm_id}
      declined={declined}
      busy={busy}
      said={said}
      button={busy ? t("bids.card.checking") : next ? t("bids.card.use", { card: cardDots(next) }) : t("bids.card.pick")}
      ready={!!next}
      foot={t("bids.card.free")}
      onPick={(id) => {
        setSaid(null);
        setPicked(id);
      }}
      onUse={() => {
        setSaid(null);
        if (next) change.mutate(next.id);
      }}
      onAddCard={onAddCard}
      onClose={close}
    />
  );
}

/** THE CARD A NEW BID USES (MESITA-6779), or one bill (MESITA-6797, `bill`:
 *  Pay Bill's black). Nothing is checked here: Send bid and Pay ask the bank,
 *  and the guest's default card does not change. */
export function PickCardSheet({ bill = false, cards, current, onAddCard, onPick, onClose }: { bill?: boolean; cards: MethodCard[]; current: string | null; onAddCard: () => void; onPick: (cardId: string) => void; onClose: () => void }) {
  const t = useT();
  const [picked, setPicked] = useState<string | null>(current);
  const next = cards.find((c) => c.id === picked) ?? null;
  return (
    <CardSheet
      title={t(bill ? "bids.card.title" : "pay.method.title")}
      tint={bill ? colors.payBill : undefined}
      cards={cards}
      picked={picked}
      button={next ? t("bids.card.use", { card: cardDots(next) }) : t("bids.card.pick")}
      ready={!!next}
      onPick={setPicked}
      onUse={() => {
        if (next) onPick(next.id);
      }}
      onAddCard={onAddCard}
      onClose={onClose}
    />
  );
}

/** The sheet both wear: the saved cards as one radio list, Add a card under
 *  them, and one button. */
function CardSheet({
  title,
  note,
  cards,
  picked,
  current = null,
  declined = [],
  busy = false,
  said = null,
  button,
  ready,
  foot,
  tint = colors.bid,
  onPick,
  onUse,
  onAddCard,
  onClose,
}: {
  title: string;
  note?: string;
  cards: MethodCard[];
  picked: string | null;
  /** The card on the live bid: named, and no change to make with it. */
  current?: string | null;
  declined?: string[];
  busy?: boolean;
  said?: string | null;
  button: string;
  ready: boolean;
  foot?: string;
  /** The chosen ring and the button: blue for a bid, black for a bill. */
  tint?: string;
  onPick: (id: string) => void;
  onUse: () => void;
  onAddCard: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const off = !ready || busy;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.scrim}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + space.lg }]} accessibilityViewIsModal>
          <View style={styles.head}>
            <Text role="payTitle" accessibilityRole="header" style={styles.grow}>{title}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={t("app.label.close")} onPress={onClose} disabled={busy} hitSlop={4} style={({ pressed }) => [styles.close, pressed && pressedStyle]}>
              <Icon strokeWidth={2.25} name="x" size={20} />
            </Pressable>
          </View>
          {note ? (
            <View style={styles.note}>
              <Text role="label" tone="bidDeep">{note}</Text>
            </View>
          ) : null}
          <ScrollView style={styles.list} accessibilityRole="radiogroup">
            {cards.map((card) => {
              const isDeclined = declined.includes(card.id);
              // The bid's own card shows as the choice until another is picked.
              const on = picked ? card.id === picked : card.id === current;
              return (
                <Pressable
                  key={card.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on, disabled: busy || isDeclined }}
                  disabled={busy || isDeclined}
                  onPress={() => onPick(card.id)}
                  style={({ pressed }) => [styles.row, pressed && pressedStyle]}
                >
                  <Icon strokeWidth={2.25} name="card" size={20} color={isDeclined ? colors.muted : colors.ink} />
                  <View style={styles.grow}>
                    <Text role="payLine" tone={isDeclined ? "muted" : "ink"}>{cardDots(card)}</Text>
                    {card.id === current ? <Text role="small" tone="muted">{t("bids.card.current")}</Text> : null}
                    {isDeclined ? <Text role="small" tone="danger">{t("bids.card.declined")}</Text> : null}
                  </View>
                  <View style={[styles.ring, on && [styles.ringOn, { borderColor: tint }]]} />
                </Pressable>
              );
            })}
            <Pressable accessibilityRole="button" disabled={busy} onPress={onAddCard} style={({ pressed }) => [styles.row, styles.last, pressed && pressedStyle]}>
              <Icon strokeWidth={2.25} name="plus" size={20} />
              <Text role="payLine">{t("bids.addCard")}</Text>
            </Pressable>
          </ScrollView>
          {said ? <Text role="small" tone="danger" accessibilityLiveRegion="polite">{said}</Text> : null}
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: off, busy }} disabled={off} onPress={onUse} style={({ pressed }) => [styles.use, { backgroundColor: tint }, off && { opacity: disabledOpacity }, pressed && pressedStyle]}>
            <Text role="payLine" tone="onBid">{button}</Text>
          </Pressable>
          {foot ? <Text role="caption" tone="muted" style={styles.foot}>{foot}</Text> : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: "flex-end", backgroundColor: colors.scoreScrim },
  sheet: { maxHeight: "85%", gap: space.md, padding: space.lg, borderTopLeftRadius: radius.panel, borderTopRightRadius: radius.panel, backgroundColor: colors.paper },
  head: { flexDirection: "row", alignItems: "center", gap: space.md },
  grow: { flex: 1, minWidth: 0 },
  close: { width: 40, height: 40, borderRadius: radius.full, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  note: { paddingHorizontal: space.md, paddingVertical: space.md, borderRadius: radius.md, backgroundColor: colors.onBidSoft },
  list: { flexGrow: 0, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 60, paddingHorizontal: space.lg, paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.fill },
  last: { borderBottomWidth: 0 },
  ring: { width: 24, height: 24, borderRadius: radius.full, borderWidth: 2, borderColor: colors.ringRest },
  ringOn: { borderWidth: 7 },
  use: { height: buttonHeight.main, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  foot: { textAlign: "center" },
});
