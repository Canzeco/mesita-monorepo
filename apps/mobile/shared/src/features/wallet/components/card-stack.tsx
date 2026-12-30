import { memo } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import type { CardColor } from "@/generated/shared/lib/card-colors";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useT } from "@/lib/i18n/useT";
import { colors, disabledOpacity, pressedSoft, radius, shadow } from "@/theme";

import { onlyLocked, type WalletEntry } from "../api";
import { bonusLines } from "../bonus-lines";
import { useCardHolder } from "../holder";
import { PlaceCard } from "./place-card";
import { CARD_PEEK } from "./wallet-card";

type StackCard = {
  placeId: string;
  name: string;
  photo: string | null;
  address: string | null;
  color: CardColor;
  currency: string;
  availableCents: number;
  pendingCents: number;
  lockedCents: number;
  /** The place left Mesita. */
  gone: boolean;
  /** The lines still landing. */
  pending: Pick<WalletEntry, "pending" | "available_at" | "amount_cents">[];
};

/** THE GUEST'S CARDS IN ONE STACK (MESITA-8099; Pato, 2026-12-28: as on the
 *  Wallet): a place's card (PlaceCard) each, in the order given, every one over
 *  the foot of the one before it. A covered card shows its head: the place, a
 *  clock while a bonus is on its way, and the amount; the last one is whole. A
 *  place that left Mesita says to ask support and opens nothing; locked credit
 *  says so in the address's place. Drawn again only when a card, or the minute
 *  its bonuses count, changes: Pay itself ticks every second. */
export const CardStack = memo(function CardStack({ cards, now, onOpen }: { cards: readonly StackCard[]; now: number; onOpen: (placeId: string) => void }) {
  const holder = useCardHolder();
  return (
    <View>
      {cards.map((card, i) => (
        <Stacked key={card.placeId} card={card} now={now} holder={holder} whole={i === cards.length - 1} onOpen={onOpen} />
      ))}
    </View>
  );
});

function Stacked({ card, now, holder, whole, onOpen }: { card: StackCard; now: number; holder: string | null; whole: boolean; onOpen: (placeId: string) => void }) {
  const t = useT();
  // MESITA-7124: a place whose Merchant account ended shows what is locked.
  const locked = onlyLocked(card);
  const amount = moneyLabel(locked ? card.lockedCents : card.availableCents, card.currency);
  const { bonuses, more } = locked || card.gone ? { bonuses: [], more: null } : bonusLines({ ...card, entries: card.pending }, now);
  const instead = card.gone ? t("pay.row.askSupport") : locked ? t("pay.card.locked") : null;
  const label = [
    t(locked ? "pay.card.lockedLabel" : "pay.card.label", { place: card.name, amount }),
    card.gone ? instead : null,
    ...bonuses.map((bonus) => t("pay.wallet.card.bonusIn", { amount: bonus.amount, time: bonus.left })),
    more,
  ].filter(Boolean).join(", ");
  return (
    <View style={whole ? null : styles.strip}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: card.gone }}
        disabled={card.gone}
        onPress={() => onOpen(card.placeId)}
        style={({ pressed }) => [styles.card, whole ? null : styles.covered, pressed && pressedSoft]}
      >
        <View style={card.gone ? styles.gone : null}>
          <PlaceCard
            place={{ name: card.name, photo: card.photo, address: instead ?? card.address, color: card.color }}
            amount={amount}
            locked={locked}
            landing={!whole && bonuses.length > 0}
            note={null}
            bonuses={bonuses}
            more={more}
            holder={holder}
            label={label}
          />
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  // Only this much of a covered card takes room; the next one starts there.
  strip: { height: CARD_PEEK },
  // Two places can share a colour (MESITA-8097): a soft shadow on the card before
  // tells the two apart, never a line (Pato, 2026-12-28, MESITA-8100).
  // The ground is behind a dimmed card, or the one under it would show through.
  card: { borderRadius: radius.panel, backgroundColor: colors.paper, overflow: "hidden", boxShadow: shadow.stack },
  // Cut a corner below the next card's edge: a tall card never shows under it.
  covered: { height: CARD_PEEK + radius.panel, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  gone: { opacity: disabledOpacity },
});
