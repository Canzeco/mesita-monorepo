import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BetaTag } from "@/components/beta-tag";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { colors, pressedStyle, radius, space, type as roles } from "@/theme";
import { HEADER_CONTROL, HEADER_HEIGHT } from "@/components/header";

import { type ActiveLocation } from "../model";
import { LocationMark } from "./location-mark";
import { useT } from "@/lib/i18n/useT";

type Props = {
  /** The chosen place, its name as Home says it; null while the device's storage answers (the web's loading frame). */
  location: ActiveLocation | null;
  /** No location at all: the web's red box, MapPinOff, "No location". */
  missing?: boolean;
  onPress: () => void;
};

/** The white band (Pato, MESITA-6967: "make header white"; it was ink
 *  from MESITA-6503): paper from the top of the screen (the safe area too) to the
 *  row's foot, the word Mesita and its Beta tag in ink, where Home looks from
 *  in its light grey box, a light hairline under it. Home's index says
 *  `statusBarStyle: "dark"` ((home)/_layout.tsx). */
export function HomeHeader({ location, missing = false, onPress }: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const tint = missing ? colors.danger : colors.ink;
  return (
    <View style={[styles.band, { paddingTop: insets.top }]}>
      <View style={styles.row}>
        {/* Mesita Beta (MESITA-5739): the word and its generated Beta tag, one header to a screen reader. */}
        <View accessible accessibilityRole="header" accessibilityLabel={t("home.label.mesitaBeta")} style={styles.wordmark}>
          <Text role="wordmark" tone="ink">
            Mesita
          </Text>
          <BetaTag wordmarkSize={roles.wordmark.fontSize} color={colors.ink} />
        </View>
        {location === null && !missing ? (
          <Skeleton style={styles.waiting} />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={missing ? t("home.label.noLocationChooseLocation") : t("home.label.locationChangeLocation", { name: location?.name })}
            onPress={onPress}
            testID="location"
            style={({ pressed }) => [styles.location, missing && styles.missing, pressed && pressedStyle]}
          >
            {location ? <LocationMark location={location} /> : <Icon strokeWidth={2.25} name="map-pin-off" size={18} color={tint} />}
            <Text role="strong" numberOfLines={1} style={[styles.name, { color: tint }]}>
              {location?.name ?? t("home.label.noLocation")}
            </Text>
            <Icon strokeWidth={2.25} name="chevron-down" size={16} color={missing ? colors.danger : colors.muted} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  band: { backgroundColor: colors.paper, borderBottomWidth: 1, borderColor: colors.border },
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
    gap: space.sm,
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
