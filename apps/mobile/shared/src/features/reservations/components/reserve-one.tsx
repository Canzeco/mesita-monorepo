import { StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { useLocale, useT } from "@/lib/i18n/useT";
import { space } from "@/theme";

import { resetDay, type GuestPlanView } from "../reserve-plan";
import { Box } from "./box";
import { MesitaOneCard } from "./mesita-one-card";

/** NONE LEFT (the deleted web guest app's ReserveProStep): what is used and when more come, the
 *  Mesita One card, and the half-made table still waiting. `checking` says a
 *  payment is being read; the foot's only button then reads it again, so a
 *  second Checkout is never offered. No `view`: that read failed. */
export function ReserveOne({ view, saved, checking }: { view: GuestPlanView | null; saved: string; checking: string | null }) {
  const t = useT();
  const locale = useLocale();
  const said = checking ? <Text role="body" tone="muted" accessibilityLiveRegion="polite">{t(checking)}</Text> : null;
  return (
    <>
      {view ? <View style={styles.top}>
        <Text role="heading" accessibilityRole="header" style={styles.center}>{t("bookings.reserve.usedCap", { cap: view.cap })}</Text>
        <Text role="body" tone="muted" style={styles.center}>{t("bookings.reserve.moreOn", { date: resetDay(undefined, locale) })}</Text>
      </View> : null}
      {view ? <MesitaOneCard view={view}>{said}</MesitaOneCard> : <Box>{said}</Box>}
      <Box title={t("bookings.reserve.savedHere")} line={saved} />
    </>
  );
}

const styles = StyleSheet.create({
  top: { gap: space.xs, paddingVertical: space.sm },
  center: { textAlign: "center" },
});
