import { Pressable, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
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

type Door = { key: "pay" | "buy" | "gift" | "reserve"; icon: IconName; label: string; path: string };

/** THE SAME, UNDER A CARD OPENED IN MINI'S WALLET: one button for what the
 *  guest most likely came to do, and the rest as tiles. Paying comes first
 *  while there are credits to pay with now; with none, buying them does.
 *  Credits still on their way pay nothing yet (MESITA-8079). */
export function PlaceDoors({ place, go }: { place: MyPlace; go: (path: string) => void }) {
  const t = useT();
  const id = encodeURIComponent(place.place_id);
  const all: (Door | false)[] = [
    place.pay_bill && { key: "pay", icon: "qr", label: t("pay.label.payBill"), path: `/pay/code?placeId=${id}` },
    place.buy && { key: "buy", icon: "percent", label: t("app.label.buyCredits"), path: `/place/${id}/offers` },
    place.gift && { key: "gift", icon: "gift", label: t("pay.label.sendGift"), path: `/wallet/place/${id}/send` },
    place.reserve && { key: "reserve", icon: "calendar-check", label: t("app.label.reserve"), path: `/reserve/${id}` },
  ];
  const doors = all.filter((door): door is Door => door !== false);
  const first = place.spendable_cents > 0 ? "pay" : "buy";
  const main = doors.find((door) => door.key === first) ?? doors.find((door) => door.key === "pay" || door.key === "buy");
  const rest = doors.filter((door) => door !== main);
  return (
    <>
      {main ? <Button kind={main.key === "buy" ? "buy" : "dark"} icon={main.key === "buy" ? undefined : main.icon} label={main.label} onPress={() => go(main.path)} /> : null}
      {rest.length > 0 ? (
        <View style={styles.tiles}>
          {rest.map((door) => (
            <Pressable
              key={door.key}
              accessibilityRole="button"
              accessibilityLabel={door.label}
              onPress={() => go(door.path)}
              style={({ pressed }) => [styles.tile, door.key === "buy" && styles.buy, door.key === "gift" && styles.gift, pressed && pressedStyle]}
            >
              {door.icon === "percent" ? (
                <Text role="payTitle" tone="prepayInk">%</Text>
              ) : (
                <Icon name={door.icon} size={22} strokeWidth={2.25} color={door.key === "gift" ? colors.giftInk : colors.ink} />
              )}
              <Text role="tileLabel" tone={door.key === "buy" ? "prepayInk" : door.key === "gift" ? "giftInk" : "ink"} numberOfLines={1} adjustsFontSizeToFit>{door.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 2 },
  round: { flex: 1, alignItems: "center", gap: space.sm },
  face: { width: 52, height: 52, borderRadius: radius.full, backgroundColor: colors.paper, alignItems: "center", justifyContent: "center" },
  label: { textAlign: "center" },
  dim: { opacity: disabledOpacity },
  tiles: { flexDirection: "row", gap: space.sm },
  tile: { flex: 1, minHeight: 76, alignItems: "center", justifyContent: "center", gap: space.xs, paddingHorizontal: space.xs, borderRadius: radius.lg, backgroundColor: colors.fill },
  buy: { backgroundColor: colors.prepayWash },
  gift: { backgroundColor: colors.giftWash },
});
