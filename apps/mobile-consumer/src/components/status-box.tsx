import { StyleSheet, View } from "react-native";

import { colors, radius, space } from "@/theme";

import { Text } from "./text";

/** ONE STATUS, ONE COLOUR, ON EVERY TICKET (Pato, MESITA-5279), the web's
 *  lib/ticket-status.ts: green done · amber waiting · blue on its way ·
 *  grey over. */
export type StatusTone = "green" | "amber" | "blue" | "grey";
export type TicketStatus = { label: string; tone: StatusTone };

const FILL = {
  green: { bg: colors.statusGreen, ink: "statusGreenInk" },
  amber: { bg: colors.statusAmber, ink: "statusAmberInk" },
  blue: { bg: colors.statusBlue, ink: "statusBlueInk" },
  grey: { bg: colors.fill, ink: "muted" },
} as const;

export function StatusBox({ status }: { status: TicketStatus }) {
  const fill = FILL[status.tone];
  return (
    <View style={[styles.box, { backgroundColor: fill.bg }]}>
      <Text role="status" tone={fill.ink} numberOfLines={1}>{status.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: radius.md, paddingHorizontal: space.sm, paddingVertical: space.xs },
});
