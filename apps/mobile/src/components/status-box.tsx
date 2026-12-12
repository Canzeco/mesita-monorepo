import { StyleSheet, View } from "react-native";

import { colors, radius, space } from "@/theme";

import { Text } from "./text";

/** ONE STATUS, ONE COLOUR, ON EVERY TICKET (Pato, MESITA-5279): the box
 *  paints the ticket catalog's five colour names (MESITA-5580): green it
 *  worked · amber waiting · blue under way · grey over · red it did not go
 *  through. The word and which colour a status wears come from the catalog
 *  (lib/ticket-status.ts), never from here. */
const FILL = {
  green: { bg: colors.statusGreen, ink: "statusGreenInk" },
  amber: { bg: colors.statusAmber, ink: "statusAmberInk" },
  blue: { bg: colors.statusBlue, ink: "statusBlueInk" },
  grey: { bg: colors.fill, ink: "muted" },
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
  box: { borderRadius: radius.md, paddingHorizontal: space.sm, paddingVertical: space.xs },
});
