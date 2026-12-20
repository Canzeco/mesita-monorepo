import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { colors, radius, space } from "@/theme";

import { placeWhere, type PayPlace } from "../places";
import { PlacePhoto } from "./photo";
import { useT } from "@/lib/i18n/useT";

/** ONE CARD FOR THE THREE LISTS (Pato, MESITA-7257: "keep standard design"):
 *  Pay Bill, Buy Credits and Gift Credits draw a place in this box, white with
 *  a thin edge on a white page: who, then the door's button. */
export function PlaceBox({ children, label }: { children: ReactNode; label?: string }) {
  return <View accessible={label ? true : undefined} accessibilityLabel={label} style={styles.card}>{children}</View>;
}

/** WHO (the web's): the photo, the name on two lines, where it is, the credits
 *  at the right. $0 is plain muted type, never a box (MESITA-5249). `note` says
 *  why the button is blocked when the credits do not. */
export function Who({ place, name, note }: { place: PayPlace; name: string; note?: string | null }) {
  const t = useT();
  const cents = place.available_cents ?? 0;
  const where = placeWhere(place);
  return (
    <View style={styles.who}>
      <PlacePhoto place={place} size={48} />
      <View style={styles.name}>
        <Text role="strong" numberOfLines={2}>{name}</Text>
        {/* Where it is, on every list (MESITA-5256, the web's). */}
        {where ? <Text role="small" tone="muted" numberOfLines={1}>{where}</Text> : null}
        {note ? <Text role="small" tone="muted">{note}</Text> : null}
      </View>
      <View style={styles.credits}>
        <Text role={cents > 0 ? "numeric" : "body"} tone={cents > 0 ? "ink" : "muted"}>{moneyLabel(cents, place.currency ?? "mxn")}</Text>
        <Text role="small" tone="muted">{t("pay.label.credits")}</Text>
      </View>
    </View>
  );
}

/** The search box and the list's margins, the same on the three lists. */
export const placeListStyles = StyleSheet.create({
  search: { letterSpacing: 0, minHeight: 48, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, paddingHorizontal: space.md, color: colors.ink, marginHorizontal: space.lg, marginTop: space.lg },
  list: { padding: space.lg, gap: space.md },
});

const styles = StyleSheet.create({
  card: { backgroundColor: colors.paper, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, padding: space.lg, gap: space.md },
  who: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: space.md },
  name: { flex: 1 },
  credits: { alignItems: "flex-end" },
});
