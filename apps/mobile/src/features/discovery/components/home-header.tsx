import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BetaTag } from "@/components/beta-tag";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { colors, pressedStyle, radius, type as roles } from "@/theme";
import { HEADER_CONTROL, HEADER_HEIGHT } from "@/components/header";

type Props = {
  /** The chosen place's name; null while the device's storage answers (the web's loading frame). */
  location: string | null;
  /** No location at all: the web's red box, MapPinOff, "No location". */
  missing?: boolean;
  onPress: () => void;
};

/** The dark band (MESITA-6503, the web's `.guest-dark` row of MESITA-6502):
 *  ink from the top of the screen (the safe area too) to the row's foot,
 *  the word Mesita and its Beta tag in paper, and where Home looks from in
 *  its light grey box, as before. The hairline under it is ink, so it melts
 *  into the band (the web's `--border: var(--ink)`) and the height holds.
 *  Home's index says `statusBarStyle: "light"` ((home)/_layout.tsx). */
export function HomeHeader({ location, missing = false, onPress }: Props) {
  const insets = useSafeAreaInsets();
  const tint = missing ? colors.danger : colors.ink;
  return (
    <View style={[styles.band, { paddingTop: insets.top }]}>
      <View style={styles.row}>
        {/* Mesita Beta (MESITA-5739): the word and its generated Beta tag, one header to a screen reader. */}
        <View accessible accessibilityRole="header" accessibilityLabel="Mesita Beta" style={styles.wordmark}>
          <Text role="wordmark" tone="paper">
            Mesita
          </Text>
          <BetaTag wordmarkSize={roles.wordmark.fontSize} color={colors.paper} />
        </View>
        {location === null && !missing ? (
          <Skeleton style={styles.waiting} />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={missing ? "No location. Choose location" : `Location: ${location}. Change location`}
            onPress={onPress}
            testID="location"
            style={({ pressed }) => [styles.location, missing && styles.missing, pressed && pressedStyle]}
          >
            <Icon strokeWidth={2.25} name={missing ? "map-pin-off" : "map-pin"} size={18} color={tint} />
            <Text role="strong" numberOfLines={1} style={[styles.name, { color: tint }]}>
              {missing ? "No location" : location}
            </Text>
            <Icon strokeWidth={2.25} name="chevron-down" size={16} color={missing ? colors.danger : colors.muted} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  band: { backgroundColor: colors.ink, borderBottomWidth: 1, borderColor: colors.ink },
  row: { height: HEADER_HEIGHT, flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 16, paddingRight: 8 },
  wordmark: { flexDirection: "row", alignItems: "center", flexShrink: 0 },
  location: {
    height: HEADER_CONTROL,
    maxWidth: "65%",
    // The word and its Beta tag never shrink, so a long place name gives way: the pill shrinks and its label truncates.
    flexShrink: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginLeft: "auto",
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: "transparent",
    borderRadius: radius.xl,
    backgroundColor: colors.fill,
  },
  missing: { backgroundColor: colors.dangerSoft },
  // The web's loading frame: h-8 w-36 rounded-full where the box goes.
  waiting: { width: 144, height: 32, marginLeft: "auto", borderRadius: radius.full },
  name: { flexShrink: 1 },
});
