"use client";

// Who a row is about: a guest's face and name, or a gift's two people.

import { customerCode, type MonitorRow } from "@/lib/monitor";
import { cn } from "@/lib/utils";
import { GuestAvatar, type GuestFace } from "./GuestAvatar";
import { useT } from "@/i18n/useT";

/** A table's guest cell: the face and the name. The row opens the guest's
 *  links in its modal (MESITA-5379), so the name is not a link. */
export function GuestCell({ row, sub }: { row: MonitorRow; sub?: string | null }) {
  const t = useT();
  return <GuestName face={row.customer ? (row.face ?? null) : null} name={row.guest ?? t("monitor.label.deletedGuest")} customer={row.customer} sub={sub} />;
}

/** A gift on a phone row (MESITA-6550): both faces and "Ana to Luis Mora";
 *  an open link reads "Not taken yet" on its grey line. */
export function GiftCell({ row, sub }: { row: MonitorRow; sub?: string | null }) {
  const t = useT();
  const from = row.guest ?? t("monitor.label.deletedGuest");
  const open = !row.other && row.payload.status === "open";
  return (
    <span className="flex items-start gap-3">
      <span className="relative flex shrink-0">
        <GuestAvatar face={row.customer ? (row.face ?? null) : null} size={28} />
        {row.other ? (
          <span className="ring-card -ml-2 rounded-full ring-2">
            <GuestAvatar face={row.other_customer ? (row.other_face ?? null) : null} size={28} />
          </span>
        ) : (
          // Nobody has taken it yet: an empty dashed face keeps the row's shape.
          <span aria-hidden className="border-border bg-card -ml-2 block size-7 rounded-full border border-dashed" />
        )}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="font-medium break-words">{row.other ? t("monitor.giftTo", { from, to: row.other }) : from}</span>
        <span className="text-muted-foreground text-ds-caption-1 break-words tabular-nums">
          {[row.customer ? customerCode(row.customer) : null, open ? t("monitor.notTakenYet") : null, sub].filter(Boolean).join(" · ")}
        </span>
      </span>
    </span>
  );
}

/** Every Monitor table's guest column (MESITA-6549): the face, the name and
 *  under it the guest's #code; a guest with no key (deleted, signed out)
 *  reads quiet with no code. On a phone row (MESITA-6550) `sub` joins the
 *  grey line, and the name and line wrap, never cut; the wide table keeps
 *  them on one line. */
export function GuestName({
  face,
  name,
  customer,
  avatar,
  sub,
}: {
  face: GuestFace;
  name: string;
  customer: string | null;
  avatar?: React.ReactNode;
  sub?: string | null;
}) {
  const line = [customer ? customerCode(customer) : null, sub].filter(Boolean).join(" · ");
  return (
    <span className="flex items-start gap-3 lg:items-center">
      {avatar ?? <GuestAvatar face={face} size={32} />}
      <span className="flex min-w-0 flex-col">
        <span className={cn("font-semibold break-words lg:max-w-[12rem] lg:truncate", !customer && "text-muted-foreground")}>{name}</span>
        {line ? <span className="text-muted-foreground text-ds-caption-1 break-words tabular-nums">{line}</span> : null}
      </span>
    </span>
  );
}
