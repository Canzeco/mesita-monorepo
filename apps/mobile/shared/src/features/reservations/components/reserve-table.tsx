import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import { TicketCard } from "@/components/ticket-card";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, space } from "@/theme";

import type { Reservation } from "../api";
import { reservationNote } from "../notes";
import { reservationStatus } from "../status";
import { dayLine, timeLine, whenLine } from "../when";
import { Box } from "./box";

/** ONE LIVE TABLE PER PLACE (MESITA-3640): the table the guest already holds
 *  here, to change or cancel instead of asking for a second one. */
export function YourTable({ row, now }: { row: Reservation; now: number }) {
  const t = useT();
  const note = reservationNote(row, now);
  return (
    <>
      <Box title={t("bookings.reserve.duplicateTitle")} line={t("bookings.reserve.duplicateLine")} />
      <TicketCard
        onGrey
        status={reservationStatus(row, now)}
        big={timeLine(row.when, row.timezone)}
        lines={note ? [t(note.key, note.values ?? {})] : []}
        facts={[
          { label: t("bookings.look.day"), value: dayLine(row.when, row.timezone) },
          ...(row.party == null ? [] : [{ label: t("bookings.look.people"), value: String(row.party) }]),
          ...(row.guestName ? [{ label: t("bookings.reserve.under"), value: row.guestName }] : []),
          ...(row.reference ? [{ label: t("bookings.look.code"), value: row.reference.replace(/^(\d{4})(\d{4})$/, "$1 $2") }] : []),
          ...(row.notes?.trim() ? [{ label: t("bookings.reserve.note"), value: row.notes.trim() }] : []),
        ]}
      />
    </>
  );
}

/** "Your reservations here": a table whose time just passed, over a new
 *  request. A tap opens it. */
export function YoursHere({ rows, now, onOpen }: { rows: readonly Reservation[]; now: number; onOpen: (id: string) => void }) {
  const t = useT();
  return (
    <Box title={t("bookings.reserve.yoursHere")}>
      {rows.map((row) => {
        const status = reservationStatus(row, now);
        const head = [whenLine(row.when, row.timezone), row.party != null ? t("bookings.list.people", { count: row.party }) : ""].filter(Boolean).join(" · ");
        return (
          <Pressable key={row.id} accessibilityRole="button" accessibilityLabel={`${head}, ${status.label}`} onPress={() => onOpen(row.id)} style={({ pressed }) => [styles.row, pressed && pressedStyle]}>
            <View style={styles.words}><Text role="body">{head}</Text></View>
            <StatusBox status={status} />
            <Icon name="chevron-right" size={16} color={colors.rowEnd} />
          </Pressable>
        );
      })}
    </Box>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: space.sm },
  words: { flex: 1, minWidth: 0 },
});
