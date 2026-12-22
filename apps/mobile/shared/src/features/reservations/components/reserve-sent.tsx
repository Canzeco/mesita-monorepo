import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { TicketCard } from "@/components/ticket-card";
import { TicketPage } from "@/components/ticket-page";
import { useCapabilities } from "@/features/auth";
import { useT } from "@/lib/i18n/useT";
import { ticketProgress } from "@/lib/ticket-progress";
import { buttonHeight, colors, pressedOpacity, radius, space } from "@/theme";

import { reservationNote } from "../notes";
import { prepayNudge } from "../prepay-nudge";
import { useReservation } from "../queries";
import { reservationStatus } from "../status";
import { useNow } from "../use-now";
import { dayLine, timeLine } from "../when";
import { TurnOnPush } from "./agent-calls";

/** What the request asked for, so the page can show it before the server's
 *  own row is read, or if that read fails. */
export type Booked = { id: string; reservedAt: string; party: number; name: string; testCall: boolean; left: { left: number; cap: number } | null };

/** SENT IS THE RESERVATION'S TICKET (the Pay canvas): its status as the server
 *  has it now, read again live. Before that read, or without it, what was
 *  booked and no status word. */
export function ReserveSent({ booked, placeName, tz, money, onOpen, onOffers, onDone }: {
  booked: Booked;
  placeName: string;
  tz: string | null;
  money: Parameters<typeof prepayNudge>[0];
  onOpen: () => void;
  onOffers: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const now = useNow();
  const [bookedAt] = useState(() => Date.now());
  // MESITA-7700: no Buy Credits nudge while Payments is off.
  const paymentsOn = useCapabilities().payments;
  const nudge = paymentsOn ? prepayNudge(money, Date.parse(booked.reservedAt), bookedAt) : null;
  const row = useReservation(booked.id).data ?? null;
  const status = row ? reservationStatus(row, now) : null;
  const waits = !status || status.key === "pending" || status.key === "calling";
  const when = row?.when || booked.reservedAt;
  const zone = row?.timezone ?? tz;
  const calls = t(booked.testCall ? "bookings.reserve.callsTest" : "bookings.reserve.callsPlace", { place: placeName });
  // A call parked for later says when (MESITA-3626); else the call is now.
  const parked = row && row.attemptsState === "scheduled" && Date.parse(row.nextAttemptAt ?? "") > now + 60_000;
  const note = row && (parked || !waits) ? reservationNote(row, now) : null;
  const lines = [note ? t(note.key, note.values ?? {}) : calls, ...(waits ? [t("bookings.reserve.willUpdate")] : [])];
  return (
    <TicketPage
      title={t("bookings.label.reservation")}
      progress={ticketProgress("reservation", status?.key ?? "pending")}
      line={placeName}
      onBack={onDone}
      buttons={[
        { label: t("bookings.reserve.seeReservation"), onPress: onOpen },
        { label: t("app.label.done"), kind: "line", onPress: onDone },
      ]}
    >
      <TicketCard
        status={status}
        big={timeLine(when, zone)}
        lines={lines}
        facts={[
          { label: t("bookings.look.day"), value: dayLine(when, zone) },
          { label: t("bookings.look.people"), value: String(row?.party ?? booked.party) },
          { label: t("bookings.reserve.under"), value: row?.guestName || booked.name },
        ]}
      />
      {waits ? <TurnOnPush /> : null}
      {nudge ? (
        // PREPAY NOW (MESITA-6379): a table far enough away has the bonus on
        // arrival; a sooner one on the next visit.
        <View style={styles.prepay} testID="reserve-done-prepay">
          <Text role="strong" tone="bonusPillInk" style={styles.words}>{t(nudge.beforeTable ? "bookings.reserve.prepayBefore" : "bookings.reserve.prepayNextVisit", { pct: nudge.pct })}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t("app.label.buyCredits")} hitSlop={space.sm} onPress={onOffers} style={({ pressed }) => [styles.buy, pressed && styles.pressed]}>
            <Text role="paySmall" tone="onPrepay">{t("bookings.label.buy")}</Text>
          </Pressable>
        </View>
      ) : null}
      {booked.left ? <Text role="small" tone="muted" style={styles.center}>{t("bookings.reserve.leftThisMonth", booked.left)}</Text> : null}
    </TicketPage>
  );
}

const styles = StyleSheet.create({
  prepay: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, borderRadius: radius.xl, backgroundColor: colors.bonusLow },
  words: { flex: 1 },
  // The system's small Buy Credits Button: a 30pt green capsule, 15 bold (MESITA-7621).
  buy: { minHeight: buttonHeight.small, justifyContent: "center", paddingHorizontal: space.lg, borderRadius: radius.full, backgroundColor: colors.prepay },
  pressed: { opacity: pressedOpacity },
  center: { textAlign: "center" },
});
