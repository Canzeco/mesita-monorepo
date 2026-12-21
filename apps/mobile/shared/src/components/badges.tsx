import { Image } from "expo-image";
import { StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { StatusBox, type StatusTone, type TicketStatus } from "@/components/status-box";
import { Text } from "@/components/text";
import { businessColors as colors, radius } from "@/theme";
import { useT } from "@/lib/i18n/useT";

export { StatusBox, type StatusTone, type TicketStatus };

const TONE = {
  green: { bg: colors.statusGreen, ink: colors.statusGreenInk },
  amber: { bg: colors.statusAmber, ink: colors.statusAmberInk },
  blue: { bg: colors.statusBlue, ink: colors.statusBlueInk },
  grey: { bg: colors.fill, ink: colors.statusGreyInk },
  red: { bg: colors.statusRed, ink: colors.statusRedInk },
} as const;

/** The design system's Badge (assets/design-system/build.py, MESITA-7512):
 *  what a row is, in one word. A 20pt capsule, a 12pt outline icon (stroke
 *  2.25) and a 12pt semibold word (caption-1). A badge names a kind; a
 *  StatusBox names a state. */
function Badge({ icon, label, bg, ink }: { icon: IconName; label: string; bg: string; ink: string }) {
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      <Icon name={icon} size={12} color={ink} strokeWidth={2.25} />
      <Text role="button" numberOfLines={1} style={{ color: ink }}>
        {label}
      </Text>
    </View>
  );
}

export function VoucherBadge({ name }: { name: string }) {
  return <Badge icon="ticket" label={name} bg={colors.prepayWash} ink={colors.prepayInk} />;
}

/** A credit row: a gift is purple "Gift" (Gift Credits' wash), bought
 *  credit grey "Credit", a spend or refund grey "Visit". */
export function CreditBadge({ kind }: { kind: "gift" | "credit" | "spend" | "refund" }) {
  const t = useT();
  if (kind === "gift") return <Badge icon="gift" label={t("app.label.gift")} bg={colors.giftWash} ink={colors.giftInk} />;
  if (kind === "credit") return <Badge icon="coins" label={t("app.label.credit")} bg={TONE.grey.bg} ink={TONE.grey.ink} />;
  return <Badge icon="receipt" label={t("app.label.visit")} bg={TONE.grey.bg} ink={TONE.grey.ink} />;
}

export function VisitBadge({ status }: { status: TicketStatus }) {
  const tone = TONE[status.tone];
  return <Badge icon="receipt" label={status.label} bg={tone.bg} ink={tone.ink} />;
}

export function CardBadge() {
  const t = useT();
  return <Badge icon="card" label={t("app.label.card")} bg={colors.ink} ink={colors.onInk} />;
}

export function CashBadge() {
  const t = useT();
  return <Badge icon="banknote" label={t("app.label.cash")} bg={TONE.green.bg} ink={TONE.green.ink} />;
}

/** How a visit was paid, always card · cash · credit. */
export function MethodBadges({ card = false, cash = false, credit = false }: { card?: boolean; cash?: boolean; credit?: boolean }) {
  return (
    <View style={styles.row}>
      {card ? <CardBadge /> : null}
      {cash ? <CashBadge /> : null}
      {credit ? <CreditBadge kind="credit" /> : null}
    </View>
  );
}

/** A guest's face: the photo or the default figure, and the Instagram disc
 *  at the bottom left when they linked it. */
export function GuestAvatar({ photo, instagram = false, size = 28, name }: { photo: string | null; instagram?: boolean; size?: number; name?: string }) {
  return (
    <View style={{ width: size, height: size }} accessibilityLabel={name}>
      {photo ? (
        <Image source={{ uri: photo }} style={[styles.face, { width: size, height: size, borderRadius: size / 2 }]} contentFit="cover" />
      ) : (
        <View style={[styles.face, styles.empty, { width: size, height: size, borderRadius: size / 2 }]}>
          <Icon name="user" size={Math.round(size * 0.55)} color={colors.noPhotoFigure} fill />
        </View>
      )}
      {instagram ? (
        <View style={styles.disc}>
          <Icon name="instagram" size={10} color={colors.onInk} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { height: 20, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, borderRadius: radius.full, alignSelf: "flex-start" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  face: { overflow: "hidden" },
  empty: { backgroundColor: colors.noPhotoField, alignItems: "center", justifyContent: "center" },
  disc: {
    position: "absolute",
    left: -3,
    bottom: -3,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.ink,
    borderWidth: 2,
    borderColor: colors.paper,
    alignItems: "center",
    justifyContent: "center",
  },
});
