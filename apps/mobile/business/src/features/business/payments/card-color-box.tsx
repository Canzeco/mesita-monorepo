import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { PlaceCard } from "@/features/wallet";
import { CARD_COLORS, type CardColor } from "@/generated/shared/lib/card-colors";
import { cardGround, businessColors as colors, disabledOpacity, pressedStyle, radius, space } from "@/theme";

import type { BusinessT } from "../access/words";
import { FreeRow, PlainCard } from "../components/settings-card";
import { setCardColor, type PlacePayments } from "./api";
import { attempt } from "./rules";

const NAME: Record<CardColor, string> = {
  pink: "offers.cardColorPink",
  peach: "offers.cardColorPeach",
  yellow: "offers.cardColorYellow",
  green: "offers.cardColorGreen",
  teal: "offers.cardColorTeal",
  blue: "offers.cardColorBlue",
  lilac: "offers.cardColorLilac",
  grey: "offers.cardColorGrey",
};

/** PREPAID › YOUR CARD (MESITA-8097, the web's CardColorCard): the card a guest
 *  keeps of this place, drawn by the guest's own component, and its eight
 *  colours. A tap saves at once; a save that fails puts the old one back. */
export function CardColorBox({ placeId, card, canEdit, onSaved, onError, t }: {
  placeId: string;
  card: NonNullable<PlacePayments["card"]>;
  canEdit: boolean;
  onSaved: (color: CardColor) => void;
  onError: (error: string | null) => void;
  t: BusinessT;
}) {
  // The colour being saved; null shows the server's.
  const [picked, setPicked] = useState<CardColor | null>(null);
  const color = picked ?? card.color;
  const pick = async (next: CardColor) => {
    if (next === color || picked) return;
    setPicked(next);
    onError(null);
    const r = await attempt(setCardColor(placeId, next));
    if (r.ok) onSaved(r.data);
    else onError(r.error);
    setPicked(null);
  };
  return (
    <PlainCard title={t("offers.cardTitle")} sub={t("offers.cardSub")}>
      <FreeRow style={styles.body}>
        <PlaceCard place={{ name: card.name, photo: card.photo, address: null, color }} amount="" locked={false} note={null} bonuses={[]} more={null} holder={null} label={`${card.name}, ${t(NAME[color])}`} />
        <View accessibilityRole="radiogroup" style={styles.swatches}>
          {CARD_COLORS.map((c) => (
            <Pressable
              key={c}
              accessibilityRole="radio"
              accessibilityLabel={t(NAME[c])}
              accessibilityState={{ checked: c === color, disabled: !canEdit }}
              disabled={!canEdit}
              onPress={() => void pick(c)}
              style={({ pressed }) => [styles.swatch, c === color && styles.on, !canEdit && styles.dim, pressed && pressedStyle]}
            >
              <View style={[styles.dot, { backgroundColor: cardGround[c] }]} />
            </Pressable>
          ))}
        </View>
        <Text role="small">{t(NAME[color])}</Text>
      </FreeRow>
    </PlainCard>
  );
}

const styles = StyleSheet.create({
  body: { gap: space.lg, paddingVertical: space.lg },
  swatches: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  swatch: { width: 44, height: 44, borderRadius: radius.full, borderWidth: 2, borderColor: "transparent", alignItems: "center", justifyContent: "center" },
  on: { borderColor: colors.ink },
  dot: { width: 34, height: 34, borderRadius: radius.full, borderWidth: 1, borderColor: colors.border },
  dim: { opacity: disabledOpacity },
});
