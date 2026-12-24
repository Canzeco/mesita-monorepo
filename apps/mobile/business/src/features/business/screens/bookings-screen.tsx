import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { GuestAvatar, StatusBox } from "@/components/badges";
import { DetailSheet } from "@/components/detail-sheet";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { DEFAULT_PLACE_TZ } from "@/generated/shared/lib/place-time";
import { space } from "@/theme";

import { useBusinessIdentity } from "../access/queries";
import { useBusinessLng, useBusinessT } from "../access/words";
import { listBookings, type BookingCursor, type BookingRow } from "../monitor/api";
import { bookingName, bookingStatus } from "../monitor/booking";
import { ExportButton } from "../monitor/export-button";
import { knownTotal, when } from "../monitor/model";
import { MonitorCard, MonitorEmpty, MonitorPage, TableFoot, TableHead } from "../monitor/monitor-page";
import { usePeriod } from "../monitor/period";
import { PhoneRows, type PhoneRow } from "../monitor/phone-rows";

/** ACTIVITY › RESERVATIONS (the web's places/[id]/activity/bookings +
 *  BookingsList, MESITA-7413, MESITA-7586): the tables guests booked here
 *  through Mesita, with the line that says what it cannot see (bookings from
 *  another system). Read-only; a row opens its sheet, where the note is. */
export function BookingsScreen({ placeId }: { placeId: string }) {
  const { guestId } = useSession();
  const languageOn = useBusinessIdentity().data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  const lng = useBusinessLng(languageOn);
  const period = usePeriod();
  const list = useInfiniteQuery({
    queryKey: ["business", "bookings", guestId, placeId, period],
    queryFn: ({ pageParam }) => listBookings(placeId, pageParam, period),
    initialPageParam: null as BookingCursor,
    getNextPageParam: (last) => last.next ?? undefined,
  });
  const first = list.data?.pages[0];
  const rows = list.data?.pages.flatMap((p) => p.rows) ?? [];
  const tz = first?.timezone ?? DEFAULT_PLACE_TZ;
  const total = knownTotal(first?.total ?? null, rows.length, Boolean(list.hasNextPage));
  const [openId, setOpenId] = useState<string | null>(null);
  const open = openId ? rows.find((r) => r.id === openId) : undefined;

  return (
    <MonitorPage
      tab="bookings"
      t={t}
      action={<ExportButton placeId={placeId} kind="bookings" filter={{ id: null, customer: null }} name="reservations" timezone={tz} />}
      pending={list.isPending}
      error={list.isFetchNextPageError ? null : list.error}
      refreshing={list.isRefetching && !list.isFetchingNextPage}
      onRefresh={() => void list.refetch()}
    >
      {first ? (
        <MonitorCard>
          <TableHead title={t("general.label.reservations")} total={total} />
          <View style={styles.note}>
            <Text role="small" tone="muted">
              {t("monitor.reservationsNote")}
            </Text>
          </View>
          {rows.length === 0 ? (
            <MonitorEmpty text={t("monitor.reservationsEmpty")} />
          ) : (
            <PhoneRows rows={rows} describe={(r) => bookingRow(r, tz, lng, t("general.label.people"))} onOpen={(r) => setOpenId(r.id)} />
          )}
          <TableFoot
            t={t}
            shown={rows.length}
            total={total}
            more={Boolean(list.hasNextPage)}
            busy={list.isFetchingNextPage}
            error={list.isFetchNextPageError ? (list.error?.message ?? null) : null}
            onOlder={() => void list.fetchNextPage()}
          />
        </MonitorCard>
      ) : null}
      {open ? (
        <DetailSheet
          open
          onClose={() => setOpenId(null)}
          face={<GuestAvatar photo={null} size={40} />}
          title={bookingName(open)}
          badge={<StatusBox status={status(open)} />}
          sub={when(open.reserved_at, tz, lng)}
          lines={[
            { label: t("general.label.tableFor"), value: when(open.reserved_at, tz, lng) },
            { label: t("general.label.people"), value: String(open.party_size) },
            { label: t("general.label.asked"), value: when(open.created_at, tz, lng) },
            { label: t("general.label.reference"), value: open.reference_code ?? "—" },
            { label: t("general.label.notes"), value: open.notes ?? "—" },
          ]}
        />
      ) : null}
    </MonitorPage>
  );
}

function status(r: BookingRow) {
  const s = bookingStatus(r);
  return { label: s?.label ?? "—", tone: s?.color ?? "grey" };
}

/** One reservation as the web's phone row: the name, when the table is for
 *  under it; the status on the right; how many people as a line. */
function bookingRow(r: BookingRow, timezone: string, lng: string, people: string): PhoneRow {
  return {
    key: r.id,
    face: <GuestAvatar photo={null} size={28} />,
    name: bookingName(r),
    sub: when(r.reserved_at, timezone, lng),
    status: status(r),
    lines: [{ label: people, value: String(r.party_size), numeric: true }],
  };
}

const styles = StyleSheet.create({
  note: { paddingHorizontal: space.lg, paddingVertical: space.md },
});
