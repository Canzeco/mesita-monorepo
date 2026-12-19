"use client";

// Revisions › Verifications: every "I run this place" request in one table,
// waiting ones first, the newest 50 decided after them (Pato, 2026-12-18,
// MESITA-7449: "just a table with multiple columns … state must be a column").
// Review opens the place's Admin tab in Mesita Business, where Approve and
// Reject with a note live (MESITA-3104).

import { SealCheckIcon } from "@phosphor-icons/react";
import { buttonClass, Chip, FOCUS_RING_CLASS, Notice } from "@/components/admin-ui";
import { ObjectTable, type ObjectColumn } from "@/components/ObjectTable";
import { PlaceName } from "@/components/PlaceName";
import { businessPlaceHref } from "@/lib/business-url";
import { formatDateTime, humanizeCode } from "@/lib/format";
import type { DecidedVerification, PendingVerification } from "./actions";

type Row = ({ status: "waiting" } & PendingVerification) | DecidedVerification;

const TONE = { waiting: "warning", approved: "success", rejected: "danger" } as const;

const COLUMNS: readonly ObjectColumn<Row>[] = [
  { label: "Place", cell: (r) => <PlaceName id={r.place_id}>{r.place_name ?? "Unnamed place"}</PlaceName> },
  { label: "State", cell: (r) => <Chip tone={TONE[r.status]}>{humanizeCode(r.status)}</Chip> },
  { label: "Person", cell: (r) => r.name },
  { label: "Asks to be", cell: (r) => `${humanizeCode(r.role)}${r.status === "waiting" && r.place_has_owner ? ", becomes editor" : ""}` },
  {
    label: "WhatsApp",
    // An older request typed without its country has a number and no link.
    cell: (r) =>
      r.status !== "waiting" ? null : r.whatsapp_url ? (
        <a href={r.whatsapp_url} target="_blank" rel="noreferrer" className={`rounded-sm underline underline-offset-4 ${FOCUS_RING_CLASS}`}>
          {r.contact}
        </a>
      ) : (
        r.contact
      ),
  },
  { label: "Instagram", cell: (r) => (r.status === "waiting" && r.instagram_handle ? `@${r.instagram_handle}` : null) },
  { label: "Note", wrap: true, cell: (r) => (r.status === "waiting" ? r.note : r.decision_note) },
  { label: "Asked", cell: (r) => (r.status === "waiting" ? formatDateTime(r.created_at) : null) },
  { label: "Decided", cell: (r) => (r.status === "waiting" ? null : formatDateTime(r.decided_at)) },
  { label: "Decided by", cell: (r) => (r.status === "waiting" ? null : r.reviewer_email) },
];

const words = (r: Row) => [r.place_name, r.name, r.status, ...(r.status === "waiting" ? [r.contact, r.phone, r.instagram_handle, r.member_number] : [r.reviewer_email])];

export function VerificationsClient({ pending, decided, more, loadError }: { pending: PendingVerification[]; decided: DecidedVerification[]; more: boolean; loadError: string | null }) {
  const rows: Row[] = [...pending.map((r) => ({ status: "waiting" as const, ...r })), ...decided];
  return (
    <ObjectTable
      icon={<SealCheckIcon aria-hidden />}
      title="Verifications"
      rows={rows}
      rowKey={(r) => r.id}
      columns={COLUMNS}
      action={(r) => (
        <a href={businessPlaceHref(r.place_id, "admin")} className={buttonClass({ tone: r.status === "waiting" ? "primary" : "secondary", size: "sm" })}>
          {r.status === "waiting" ? "Review" : "Open"}
        </a>
      )}
      words={words}
      placeholder="Place, person or phone"
      empty="No one has asked to run a place yet."
      loadError={loadError}
    >
      {more ? <Notice tone="warning">{`More than ${pending.length} are waiting. Decide these and the rest appear.`}</Notice> : null}
    </ObjectTable>
  );
}
