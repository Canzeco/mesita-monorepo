import { Pressable, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

const LOOK = {
  pay: { fill: colors.payBill, tone: "onPayBill" },
  buy: { fill: colors.prepay, tone: "onPrepay" },
  gift: { fill: colors.giftInk, tone: "onInk" },
  bid: { fill: colors.bid, tone: "onBid" },
} as const;

/** ONE BUTTON FOR THE THREE LISTS (Pato, MESITA-7473): Pay Bill, a voucher and
 *  Gift Credits share its height, corners and type; only the color is the
 *  door's (Bid, in Buy Credits' list, wears the bid's blue: MESITA-7775). With no `onPress` it is blocked: the same button in grey, a lock by
 *  its name and Not available under it. */
export function PlaceButton({ look, name, icon, line, label, tight = false, onPress }: {
  look: keyof typeof LOOK;
  name: string;
  /** A mark before the name: the QR on the Pay tab's Pay Bill (Pato, 2026-12-27,
   *  MESITA-8094). Blocked, the lock takes its place. */
  icon?: IconName;
  /** A short line under the name: a voucher's price. */
  line?: string | null;
  /** One of three in the row (MESITA-8093): smaller words, thinner sides. */
  tight?: boolean;
  /** What a screen reader says on the open button. */
  label: string;
  onPress?: () => void;
}) {
  const t = useT();
  const size = tight ? "chipBold" : "tileValue";
  if (!onPress) {
    const off = t("pay.pick.notAvailable");
    return (
      <View accessible accessibilityRole="button" accessibilityState={{ disabled: true }} accessibilityLabel={`${name}. ${off}`} style={[styles.button, tight && styles.tight, styles.off]}>
        <View style={styles.name}>
          <Icon name="lock" size={14} strokeWidth={2} color={colors.offInk} />
          <Text role={size} tone="offInk" numberOfLines={1} adjustsFontSizeToFit={tight} minimumFontScale={0.75}>{name}</Text>
        </View>
        <Text role="tileLabel" tone="offInk" numberOfLines={1}>{off}</Text>
      </View>
    );
  }
  const { fill, tone } = LOOK[look];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.button, tight && styles.tight, { backgroundColor: fill }, pressed && pressedStyle]}>
      {icon ? (
        <View style={styles.name}>
          <Icon name={icon} size={16} strokeWidth={2.25} color={colors[tone]} />
          <Text role={size} tone={tone} numberOfLines={1} adjustsFontSizeToFit={tight} minimumFontScale={0.75}>{name}</Text>
        </View>
      ) : (
        <Text role={size} tone={tone} numberOfLines={1} adjustsFontSizeToFit={tight} minimumFontScale={0.75}>{name}</Text>
      )}
      {line ? <Text role="tileLabel" tone={tone} numberOfLines={1}>{line}</Text> : null}
    </Pressable>
  );
}

/** The card's buttons side by side, each an equal share of the row. */
export const placeButtonRow = StyleSheet.create({ row: { flexDirection: "row", gap: space.sm } }).row;

const styles = StyleSheet.create({
  button: { flexGrow: 1, flexBasis: 0, minHeight: 56, borderRadius: radius.md, gap: 2, paddingHorizontal: space.sm, alignItems: "center", justifyContent: "center" },
  tight: { paddingHorizontal: space.xs },
  off: { backgroundColor: colors.fill },
  name: { flexDirection: "row", alignItems: "center", gap: space.xs },
});
