import { StyleSheet, View } from "react-native";

import { DS } from "@/generated/design-system";
import { colors, radius } from "@/theme";

import { Text } from "./text";

/** ONE STATUS, ONE COLOUR, ON EVERY TICKET (Pato, MESITA-5279): the box
 *  paints the ticket catalog's five colour names (MESITA-5580): green it
 *  worked · amber waiting · blue under way · grey over · red it did not go
 *  through. The word and which colour a status wears come from the catalog
 *  (lib/ticket-status.ts), never from here. It wears the design system's
 *  StatusBox (assets/design-system/build.py, MESITA-7522): a capsule with a
 *  soft fill and dark words in the same hue, 12 semibold. */
const FILL = {
  green: { bg: colors.statusGreen, ink: "statusGreenInk" },
  amber: { bg: colors.statusAmber, ink: "statusAmberInk" },
  blue: { bg: colors.statusBlue, ink: "statusBlueInk" },
  grey: { bg: DS.color.statusGrey, ink: "statusGreyInk" },
  red: { bg: colors.statusRed, ink: "statusRedInk" },
} as const;

export type StatusTone = keyof typeof FILL;
/** `key` is the catalog's: a ticket's mark reads it (ticket-card.tsx). */
export type TicketStatus = { label: string; tone: StatusTone; key?: string };

export function StatusBox({ status }: { status: TicketStatus }) {
  const fill = FILL[status.tone];
  return (
    <View style={[styles.box, { backgroundColor: fill.bg }]}>
      <Text role="status" tone={fill.ink} numberOfLines={1}>{status.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // The system's StatusBox: a capsule, 3 over and under, 10 each side.
  box: { borderRadius: radius.full, paddingHorizontal: 10, paddingVertical: 3 },
});
