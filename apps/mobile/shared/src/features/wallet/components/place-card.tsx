import { Pressable, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import type { CardColor } from "@/generated/shared/lib/card-colors";
import { cardGround, colors, pressedStyle, radius, space } from "@/theme";

import { Mark } from "./mark";

/** The place's picture: big, as on the Wallet's cards. */
const MARK = 48;

/** A PLACE'S CARD IN MESITA MINI (MESITA-8095, the canvas board PlaceNext):
 *  the place, its address and the guest's credits there; under a rule, what
 *  waits here and one line for each bonus still to land, a clock, the time
 *  left and the amount in green; under a second rule the guest's name as they
 *  wrote it (Pato, 2026-12-28: never all capitals) and the wordmark. The
 *  ground is the place's own colour (MESITA-8097). No stamps: Loyalty is off
 *  (MESITA-8090). Read as one picture; `label` says it.
 *  Mesita's Pay page stacks it (card-stack.tsx); on the card's own page there
 *  the place's name has a small arrow that opens the place (`onPlace`,
 *  MESITA-8099). */
export function PlaceCard({ place, amount, locked, landing = false, note, bonuses, more, holder, label, onPlace }: {
  place: { name: string; photo: string | null; address: string | null; color: CardColor };
  amount: string;
  /** The amount is credit locked since the place's Merchant account ended. */
  locked: boolean;
  /** Covered by the next card: a clock by the amount says a bonus is on its way. */
  landing?: boolean;
  /** What waits here, the most pressing: a bill to pay, a purchase confirming, a refund. */
  note: { icon: IconName; text: string } | null;
  /** Each bonus still to land, the soonest first; `left` is null with no time yet. */
  bonuses: readonly { key: string; left: string; amount: string }[];
  /** "+2 more", past the lines drawn. */
  more: string | null;
  holder: string | null;
  label: string;
  /** The place's own page. With it the name is a link, so the card is not one picture. */
  onPlace?: { label: string; onPress: () => void };
}) {
  return (
    <View accessible={!onPlace} accessibilityRole={onPlace ? undefined : "image"} accessibilityLabel={onPlace ? undefined : label} style={[styles.card, { backgroundColor: cardGround[place.color] }]}>
      <View style={styles.head}>
        <Mark card={place} square size={MARK} />
        <Pressable
          accessible={!!onPlace}
          accessibilityRole={onPlace ? "link" : undefined}
          accessibilityLabel={onPlace?.label}
          disabled={!onPlace}
          // Without a page to open, a tap here is the card's own.
          pointerEvents={onPlace ? "auto" : "none"}
          hitSlop={space.sm}
          onPress={onPlace?.onPress}
          style={({ pressed }) => [styles.flex, pressed && pressedStyle]}
        >
          <View style={styles.name}>
            <Text role="strong" numberOfLines={1} style={styles.shrink}>{place.name}</Text>
            {onPlace ? <Icon name="chevron-right" size={16} strokeWidth={2.25} /> : null}
          </View>
          {place.address ? <Text role="caption" tone="muted" numberOfLines={1}>{place.address}</Text> : null}
        </Pressable>
        <View style={styles.amount}>
          {locked ? <Icon name="lock" size={16} strokeWidth={2.25} /> : landing ? <Icon name="clock" size={16} strokeWidth={2.25} color={colors.bonusPillInk} /> : null}
          <Text role="payLine" numberOfLines={1}>{amount}</Text>
        </View>
      </View>
      {note || bonuses.length > 0 ? (
        <View style={[styles.lines, styles.rule]}>
          {note ? (
            <View style={styles.left}>
              <Icon name={note.icon} size={16} strokeWidth={2.25} />
              <Text role="small" numberOfLines={1} style={styles.flex}>{note.text}</Text>
            </View>
          ) : null}
          {bonuses.map((bonus) => (
            <View key={bonus.key} style={styles.line}>
              <View style={styles.left}>
                <Icon name="clock" size={16} strokeWidth={2.25} color={colors.bonusPillInk} />
                <Text role="small" tone="bonusPillInk" numberOfLines={1} style={styles.digits}>{bonus.left}</Text>
              </View>
              <Text role="payLine" tone="bonusPillInk" numberOfLines={1}>{bonus.amount}</Text>
            </View>
          ))}
          {more ? <Text role="small" tone="bonusPillInk">{more}</Text> : null}
        </View>
      ) : null}
      <View style={[styles.foot, styles.rule]}>
        <Text role="label" numberOfLines={1} style={styles.flex}>{holder ?? ""}</Text>
        <Text role="cardWordmark">
          mesita<Text role="cardWordmark" tone="brand">.</Text>
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  name: { flexDirection: "row", alignItems: "center", gap: space.xs },
  digits: { fontVariant: ["tabular-nums"] },
  // A bank card's corner; it grows with its lines and is never shorter than a card.
  card: { width: "100%", minHeight: 208, borderRadius: radius.panel, padding: space.lg, gap: space.md },
  head: { flexDirection: "row", alignItems: "center", gap: space.md },
  amount: { flexDirection: "row", alignItems: "center", gap: space.xs },
  rule: { borderTopWidth: 1, borderTopColor: colors.hairline, paddingTop: space.md },
  lines: { gap: space.xs },
  line: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
  left: { flexShrink: 1, flexDirection: "row", alignItems: "center", gap: space.xs },
  // The guest's name and the wordmark stand at the card's foot.
  foot: { marginTop: "auto", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
});
