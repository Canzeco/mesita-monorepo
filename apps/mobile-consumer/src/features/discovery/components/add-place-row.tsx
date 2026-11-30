import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { WEB_ADD_LABEL } from "@/features/place";
import { colors, radius, text, weight } from "@/theme";

/** The web's HomeAddPlaceRow (MESITA-5257): one slim black row between
 *  Home's batches of places; it left the Categories window (MESITA-5240).
 *  `web`: adding is paid and opens mesita.ai (MESITA-5180). */
/** `tall`: Home's between-batches card, a place card's 2:1 box (MESITA-5269). */
export function AddPlaceRow({ web, onPress, tall = false }: { web: boolean; onPress: () => void; tall?: boolean }) {
  return (
    <Pressable
      accessibilityRole={web ? "link" : "button"}
      accessibilityLabel={web ? WEB_ADD_LABEL : "Add a place to Mesita"}
      onPress={onPress}
      style={tall ? styles.tall : styles.add}
      testID="home-add-place"
    >
      {({ pressed }) => (
        <>
          <Text style={tall ? styles.tallLine : styles.line} numberOfLines={1}>
            Not on Mesita yet?
          </Text>
          {tall ? <Text style={styles.sub}>Add it, and an AI builds its profile</Text> : null}
          <View style={[styles.cta, pressed && styles.pressed]}>
            <Icon strokeWidth={2} name="zap" size={16} color={colors.ink} fill />
            <Text role="label">{web ? WEB_ADD_LABEL : "Add a place"}</Text>
          </View>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // The web's h-14 rounded-2xl bg-foreground pl-5 pr-2.5.
  add: {
    height: 56,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingLeft: 20,
    paddingRight: 10,
    borderRadius: radius["2xl"],
    backgroundColor: colors.ink,
  },
  line: { ...text.sm, flexShrink: 1, fontWeight: weight.semibold, color: colors.paper },
  cta: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    borderRadius: radius.full,
    backgroundColor: colors.paper,
  },
  pressed: { transform: [{ scale: 0.96 }] },
  // The web's aspect-[2/1] rounded-2xl, words stacked over the pill.
  tall: {
    aspectRatio: 2,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    paddingHorizontal: 24,
    borderRadius: radius["2xl"],
    backgroundColor: colors.ink,
  },
  tallLine: { ...text.lg, fontWeight: weight.semibold, color: colors.paper, textAlign: "center" },
  sub: { ...text.sm, color: colors.paper, opacity: 0.7, textAlign: "center" },
});
