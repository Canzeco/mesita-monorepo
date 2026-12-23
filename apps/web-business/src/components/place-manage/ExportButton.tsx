"use client";

// Export (MESITA-4554, Pato: "add button to export excel always, but top
// right"): every Activity list downloads as a CSV file Excel opens (UTF-8 with
// a BOM, so accents survive). It reads every page with the same filters the
// screen shows, up to 5,000 rows, through the same EFs, which refuse a role the page
// refuses.
// MESITA-6026: every file starts Guest name · Customer no., every date is
// ISO-8601 in the place's time with its offset, and the server is asked for
// no analytics (`no_analytics`), which an export would throw away.
import type { MonitorPeriod } from "@/lib/monitor-period";
import { useState } from "react";
import { DownloadSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { getPayouts, listCustomers, listMonitor } from "@/lib/api/monitor";
import { listPlaceViewsLog, type ViewsList } from "@/lib/api/views";
import { listBookings } from "@/lib/api/bookings";
import { listRewardEvents } from "@/lib/api/rewards";
import { REWARD_EVENT_COLUMNS, rewardEventGuest } from "@/lib/reward-events";
import { BOOKING_COLUMNS, bookingName, type BookingCursor } from "@/lib/bookings";
import {
  customerLabel,
  isoLocal,
  payoutStatus,
  type CustomerCursor,
  type MonitorCursor,
  type MonitorFilter,
  type MonitorKind,
} from "@/lib/monitor";
import { HeaderActions } from "@/components/shell/HeaderActions";
import { FOCUS_RING_CLASS, TOUCH_TARGET_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { COMMERCE_ACCOUNT, STRIPE_ACCOUNT } from "@/lib/row-account";
import { useCapabilities } from "@/lib/place-tab";
import { customerColumns, MONITOR_COLUMNS, csvText, guestText, safeCell } from "@/lib/monitor-columns";
import { useT } from "@/i18n/useT";
import { word } from "@/i18n/word";

const MAX = 5000;
/** Every export's first two columns, in this order (MESITA-6026). */
const who = () => [word("monitor.label.guestName"), word("monitor.label.customerNo")];
/** How long the file's blob URL outlives the click: the download must start
 *  first (MESITA-6026). */
const REVOKE_AFTER_MS = 10_000;

type ExportKind = MonitorKind | "customers" | ViewsList | "bookings" | "reward-events" | "payouts";

/** The rows as the file's text (Bids' export reads it too, MESITA-6544). */
export function csv(rows: string[][]): string {
  // A cell a spreadsheet would run as a formula is quoted first (MESITA-4682).
  const cell = (raw: string) => {
    const v = safeCell(raw);
    return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  return "﻿" + rows.map((r) => r.map(cell).join(",")).join("\n");
}

/** A Monitor list's CSV: the same columns the screen shows (MESITA-4682);
 *  every Monitor kind is a table (MESITA-6038). */
async function monitorRows(placeId: string, kind: MonitorKind, filter: MonitorFilter): Promise<string[][]> {
  const cols = MONITOR_COLUMNS[kind];
  const out: string[][] = [[...who(), ...cols.map((c) => (c.group ? `${c.group} ${c.label}` : c.label))]];
  let before: MonitorCursor = null;
  do {
    const r = await listMonitor(placeId, kind, filter, before, true);
    if (!r.ok) throw new Error(r.error);
    for (const row of r.data.rows) {
      out.push([guestText(row), row.customer ? customerLabel(row.customer) : "", ...cols.map((c) => csvText(c, row, r.data.timezone))]);
    }
    before = r.data.next;
  } while (before && out.length <= MAX);
  return out;
}

async function customerRows(placeId: string, customer: string | null, period: MonitorPeriod | null, paymentsOn: boolean): Promise<string[][]> {
  // MESITA-7700: the file holds the columns the page shows.
  const columns = customerColumns(paymentsOn);
  const out: string[][] = [[...who(), ...columns.map((c) => c.label)]];
  let before: CustomerCursor = null;
  do {
    const r = await listCustomers(placeId, customer, before, true, period);
    if (!r.ok) throw new Error(r.error);
    for (const c of r.data.rows) out.push([c.guest, customerLabel(c.customer), ...columns.map((col) => csvText(col, c, r.data.timezone))]);
    before = r.data.next;
  } while (before && out.length <= MAX);
  return out;
}

/** The views log answers no timezone: the page passes the place's. */
async function viewRows(placeId: string, list: ViewsList, customer: string | null, timezone: string, period: MonitorPeriod | null): Promise<string[][]> {
  const out: string[][] = [[...who(), word("profile.label.date"), "Instagram"]];
  let before: string | null = null;
  do {
    const r = await listPlaceViewsLog(placeId, list, before ?? undefined, customer, period);
    if (!r.ok) throw new Error(r.error);
    for (const e of r.data.events) {
      out.push([e.person.name, e.customer ? customerLabel(e.customer) : "", isoLocal(e.at, timezone), e.person.handle ? `@${e.person.handle}` : ""]);
    }
    before = r.data.next;
  } while (before && out.length <= MAX);
  return out;
}

/** Reservations (MESITA-7413). The name a table is under is no customer, so
 *  Customer no. stays empty. */
async function bookingRows(placeId: string, period: MonitorPeriod | null): Promise<string[][]> {
  const out: string[][] = [[...who(), ...BOOKING_COLUMNS.map((c) => c.label)]];
  let before: BookingCursor = null;
  do {
    const r = await listBookings(placeId, period, before);
    if (!r.ok) throw new Error(r.error);
    for (const b of r.data.rows) out.push([bookingName(b), "", ...BOOKING_COLUMNS.map((c) => csvText(c, b, r.data.timezone))]);
    before = r.data.next;
  } while (before && out.length <= MAX);
  return out;
}

/** Rewards (MESITA-7750). The card names a guest by first name and initial
 *  only, so Customer no. stays empty. */
async function rewardEventRows(placeId: string, period: MonitorPeriod | null): Promise<string[][]> {
  const out: string[][] = [[...who(), ...REWARD_EVENT_COLUMNS.map((c) => c.label)]];
  let before: number | null = null;
  do {
    const r = await listRewardEvents(placeId, period, before);
    if (!r.ok) throw new Error(r.error);
    for (const e of r.data.rows) out.push([rewardEventGuest(e), "", ...REWARD_EVENT_COLUMNS.map((c) => csvText(c, e, r.data.timezone))]);
    before = r.data.next;
  } while (before !== null && out.length <= MAX);
  return out;
}

/** Payouts (MESITA-6549: Export on every Monitor page): live from Stripe,
 *  page by page. A payout has no guest, so no Guest name or Customer no.;
 *  Started is ISO-8601 in the place's time, Arrives Stripe's own date, the
 *  amount in its minor unit with its currency, as Stripe holds it. */
async function payoutRows(placeId: string, timezone: string, period: MonitorPeriod | null): Promise<string[][]> {
  const out: string[][] = [[word("profile.label.bank"), word("profile.label.started"), word("profile.label.arrives"), "Amount (minor unit)", word("profile.label.currency"), word("common.label.status"), word("profile.label.whyItFailed"), word("profile.label.payoutId"), COMMERCE_ACCOUNT.label, STRIPE_ACCOUNT.label]];
  let before: string | null = null;
  do {
    const r = await getPayouts(placeId, before, period);
    if (!r.ok) throw new Error(r.error);
    if (r.data.state !== "ok") throw new Error(r.data.state === "no_account" ? word("profile.label.noStripeAccount") : word("profile.label.stripeDidNotAnswer"));
    for (const p of r.data.payouts) {
      out.push([
        p.bank ?? "",
        p.created ? isoLocal(p.created, timezone) : "",
        p.arrival_date ? p.arrival_date.slice(0, 10) : "",
        String(p.amount_cents),
        p.currency.toUpperCase(),
        payoutStatus(p.status),
        p.failure_message ?? "",
        p.id,
        csvText(COMMERCE_ACCOUNT, p, timezone),
        csvText(STRIPE_ACCOUNT, p, timezone),
      ]);
    }
    before = r.data.next;
  } while (before && out.length <= MAX);
  return out;
}

export function ExportButton({
  placeId,
  kind,
  filter = {},
  name,
  timezone = "America/Mexico_City",
}: {
  placeId: string;
  kind: ExportKind;
  filter?: MonitorFilter;
  /** The file's name, e.g. "bills". */
  name: string;
  /** The place's timezone, for a list whose read does not answer one (Views, Likes, Payouts). */
  timezone?: string;
}) {
  const t = useT();
  const paymentsOn = useCapabilities().payments;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-wrap items-center gap-2">
      {error ? (
        <span role="alert" className="text-destructive text-ds-caption-1">
          {error}
        </span>
      ) : null}
      <button
        type="button"
        // A secondary action beside the page's title: outlined, never the
        // near-black of a main action; a 44 px touch target (MESITA-5673).
        className={cn(
          "bg-card border-border text-foreground hover:bg-muted inline-flex h-11 items-center gap-2 rounded-full border px-5 lg:h-12 text-ds-subhead font-semibold disabled:opacity-50",
          FOCUS_RING_CLASS,
          TOUCH_TARGET_CLASS,
        )}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const rows =
              kind === "customers"
                ? await customerRows(placeId, filter.id ?? null, filter.period ?? null, paymentsOn)
                : kind === "views" || kind === "likes"
                  ? await viewRows(placeId, kind, filter.customer ?? null, timezone, filter.period ?? null)
                  : kind === "bookings"
                    ? await bookingRows(placeId, filter.period ?? null)
                  : kind === "reward-events"
                    ? await rewardEventRows(placeId, filter.period ?? null)
                  : kind === "payouts"
                    ? await payoutRows(placeId, timezone, filter.period ?? null)
                    : await monitorRows(placeId, kind, filter);
            const blob = new Blob([csv(rows)], { type: "text/csv;charset=utf-8" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `mesita-${name}-${new Date().toISOString().slice(0, 10)}.csv`;
            a.click();
            window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
          } catch (e) {
            setError(e instanceof Error ? e.message : t("profile.label.exportFailed"));
          } finally {
            setBusy(false);
          }
        }}
      >
        <DownloadSimpleIcon size={14} weight="bold" aria-hidden />
        {busy ? t("profile.label.exporting") : t("profile.label.export")}
      </button>
    </span>
  );
}

/** A Monitor page's actions, in the page header top right (MESITA-4555). */
export function MonitorToolbar({ children }: { children: React.ReactNode }) {
  return <HeaderActions>{children}</HeaderActions>;
}
