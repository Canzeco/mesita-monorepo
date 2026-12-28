import { Pressable, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, disabledOpacity, pressedStyle, radius, space } from "@/theme";

import type { MyPlace } from "../my-places";

/** One round button under a card, on the dark panel. */
export function Round({ icon, label, onPress, dim = false }: { icon: IconName; label: string; onPress: () => void; dim?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.round, dim && styles.dim, pressed && pressedStyle]}>
      <View style={styles.face}>
        {icon === "percent" ? <Text role="payTitle">%</Text> : <Icon name={icon} size={22} strokeWidth={2.25} />}
      </View>
      {/* Two words, two lines, on every phone. */}
      <Text role="caption" tone="onInk" style={styles.label}>{label.replace(" ", "\n")}</Text>
    </Pressable>
  );
}

/** WHAT THE GUEST CAN DO AT ONE OF THEIR OWN PLACES (Mesita Mini): only what
 *  is on there now, the server's answer. */
export function MyPlaceActions({ place, go }: { place: MyPlace; go: (path: string) => void }) {
  const t = useT();
  const id = encodeURIComponent(place.place_id);
  return (
    <View style={styles.row}>
      {place.buy ? <Round icon="percent" label={t("app.label.buyCredits")} onPress={() => go(`/place/${id}/offers`)} /> : null}
      {place.pay_bill ? <Round icon="qr" label={t("pay.label.payBill")} onPress={() => go(`/pay/code?placeId=${id}`)} /> : null}
      {place.gift ? <Round icon="gift" label={t("pay.label.sendGift")} onPress={() => go(`/wallet/place/${id}/send`)} /> : null}
      {place.reserve ? <Round icon="calendar-check" label={t("app.label.reserve")} onPress={() => go(`/reserve/${id}`)} /> : null}
    </View>
  );
}

const SQUARE = {
  buy: { fill: colors.prepay, tone: "onPrepay", soft: "onPrepay" },
  pay: { fill: colors.buttonMain, tone: "onButtonMain", soft: "onButtonMain" },
  gift: { fill: colors.paper, tone: "ink", soft: "muted" },
} as const;

/** ONE OF THE THREE SQUARES UNDER A PLACE'S CARD IN MESITA MINI (MESITA-8095;
 *  Pato, 2026-12-28: "haz el color de Buy Credits verde", Pay Bill pink, Gift
 *  Credits white): its mark in a dark round, its name and one line under it.
 *  `dim`: it is off here, and its line says why; it is dimmed, never removed.
 *  With no `onPress` it does nothing. */
export function Square({ look, icon, name, line, dim = false, onPress }: { look: keyof typeof SQUARE; icon: IconName; name: string; line: string | null; dim?: boolean; onPress?: () => void }) {
  const { fill, tone, soft } = SQUARE[look];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={line ? `${name}. ${line}` : name}
      accessibilityState={{ disabled: dim }}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.square, { backgroundColor: fill }, dim && styles.dim, pressed && pressedStyle]}
    >
      <View style={styles.disc}>
        <Icon name={icon} size={18} strokeWidth={2.25} color={colors.onInk} />
      </View>
      <View style={styles.words}>
        <Text role="chipBold" tone={tone} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.label}>{name}</Text>
        {line ? <Text role="caption" tone={soft} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.label}>{line}</Text> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 2 },
  round: { flex: 1, alignItems: "center", gap: space.sm },
  face: { width: 52, height: 52, borderRadius: radius.full, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center" },
  label: { textAlign: "center" },
  dim: { opacity: disabledOpacity },
  square: { flex: 1, flexBasis: 0, minHeight: 96, alignItems: "center", justifyContent: "center", gap: space.sm, paddingHorizontal: space.xs, borderRadius: radius.panel },
  disc: { width: 36, height: 36, borderRadius: radius.full, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  words: { alignSelf: "stretch" },
});
