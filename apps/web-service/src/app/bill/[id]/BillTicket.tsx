"use client";

import { UserIcon } from "@/components/icons";

// The bill's ticket parts (BillScreen.tsx): the guest's who and the ticket's
// label and amount lines.

export type TicketLine = { label: string; value: string; good?: boolean };

/** The guest's photo (or a person mark), first name and the place. */
export function GuestWho({ photo, name, place }: { photo: string | null; name: string; place: string }) {
  return (
    <div className="tk-who">
      <span className="tk-photo" aria-hidden>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {photo ? <img src={photo} alt="" /> : <UserIcon className="pay-icon" />}
      </span>
      <span className="tk-names">
        <b>{name}</b>
        <span>{place}</span>
      </span>
    </div>
  );
}

/** A ticket's label and amount lines; a `good` line (credit) reads green. */
export function TicketLines({ lines }: { lines: TicketLine[] }) {
  return (
    <ul className="tk-lines">
      {lines.map((l) => (
        <li key={l.label} className={l.good ? "tk-good" : undefined}>
          <span>{l.label}</span>
          <b>{l.value}</b>
        </li>
      ))}
    </ul>
  );
}
