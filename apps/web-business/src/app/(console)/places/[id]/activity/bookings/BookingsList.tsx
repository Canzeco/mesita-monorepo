"use client";

// The Monitor pattern's one table over the place's Mesita reservations, with
// the line that says what it cannot see: bookings from another system
// (Pato, MESITA-7413). A row opens its modal, where the guest's note is.

import { useState } from "react";
import { GuestAvatar } from "@/components/place-manage/GuestAvatar";
import {
  knownTotal,
  MonitorCard,
  MonitorEmpty,
  TableFoot,
  TableHead,
} from "@/components/place-manage/MonitorFrame";
import { MonitorTable } from "@/components/place-manage/MonitorTable";
import { Line, RowModal, useOpenRow } from "@/components/place-manage/RowModal";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { useLanguage, useT } from "@/i18n/useT";
import { listBookings } from "@/lib/api/bookings";
import { attempt } from "@/lib/attempt";
import { BOOKING_COLUMNS, bookingName, type BookingRow, type BookingsPage } from "@/lib/bookings";
import type { MonitorPeriod } from "@/lib/monitor-period";

function Guest({ row, sub }: { row: BookingRow; sub?: string | null }) {
  return (
    <span className="flex items-start gap-3 lg:items-center">
      <GuestAvatar face={null} size={32} />
      <span className="flex min-w-0 flex-col">
        <span className="font-semibold break-words lg:max-w-[16rem] lg:truncate">{bookingName(row)}</span>
        {sub ? <span className="text-muted-foreground text-ds-caption-1 break-words tabular-nums">{sub}</span> : null}
      </span>
    </span>
  );
}

export function BookingsList({ placeId, period, initial }: { placeId: string; period: MonitorPeriod; initial: BookingsPage }) {
  const t = useT();
  const { language } = useLanguage();
  const [rows, setRows] = useState(initial.rows);
  const [next, setNext] = useState(initial.next);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const modal = useOpenRow();
  const open = modal.openId ? rows.find((r) => r.id === modal.openId) : undefined;
  const { timezone } = initial;
  const total = knownTotal(initial.total, rows.length, Boolean(next));

  async function older() {
    if (!next) return;
    setBusy(true);
    setError(null);
    const r = await attempt(listBookings(placeId, period, next));
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setRows((all) => [...all, ...r.data.rows]);
    setNext(r.data.next);
  }

  return (
    <MonitorCard>
      <TableHead title={t("general.label.reservations")} total={total} />
      <p className="text-muted-foreground -mt-2 px-4 pb-4 text-ds-subhead sm:px-6">{t("monitor.reservationsNote")}</p>
      {rows.length === 0 ? (
        <MonitorEmpty text={t("monitor.reservationsEmpty")} />
      ) : (
        <MonitorTable
          rows={rows}
          rowKey={(r) => r.id}
          guestLabel="Guest"
          guest={(r, sub) => <Guest row={r} sub={sub} />}
          columns={BOOKING_COLUMNS}
          timezone={timezone}
          onOpen={(r) => modal.open(r.id)}
        />
      )}
      <TableFoot shown={rows.length} total={total} more={Boolean(next)} busy={busy} error={error} onOlder={() => void older()} />
      {open ? (
        <RowModal face={<GuestAvatar face={null} size={40} />} title={bookingName(open)} onClose={modal.close}>
          <dl className="flex flex-col">
            {BOOKING_COLUMNS.map((c) => {
              const text = c.text(open, timezone, language);
              const color = c.tone?.(open) ?? null;
              return <Line key={c.label} label={c.label} value={color ? <StatusBox label={text} color={color} /> : text} />;
            })}
          </dl>
        </RowModal>
      ) : null}
    </MonitorCard>
  );
}
