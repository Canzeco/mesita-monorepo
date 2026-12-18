"use client";

// Objects › Managers' list (MESITA-7323): the search box and the people it
// leaves. The list is whole, so the search runs here, as Consumers' does.

import { useMemo, useState } from "react";
import { EmptyState, FOCUS_RING_CLASS, SearchField } from "@/components/admin-ui";
import { PlaceDoor } from "@/components/PlaceDoor";
import { businessPlaceHref } from "@/lib/business-url";
import { formatCount, formatShortDate, humanizeCode } from "@/lib/format";
import type { Manager } from "./actions";

const METHOD: Record<string, string> = { phone_code: "Phone call code" };

export type Person = {
  consumerId: string;
  name: string;
  code: string | null;
  email: string | null;
  phone: string | null;
  places: Manager[];
};

/** Name and member number, then Email and Phone; long strings break, never widen the row. */
function PersonCell({ p }: { p: Person }) {
  const lines = [
    p.email ? { label: "Email", value: p.email } : null,
    p.phone ? { label: "Phone", value: p.phone } : null,
  ].filter((l): l is { label: string; value: string } => l !== null);
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="min-w-0">
        <p className="text-foreground font-semibold break-words">{p.name}</p>
        {p.code ? <p className="type-label text-muted-foreground mt-0.5">#{p.code}</p> : null}
      </div>
      {lines.length > 0 ? (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-sm">
          {lines.map((l) => (
            <div key={l.label} className="contents">
              <dt className="text-muted-foreground">{l.label}</dt>
              <dd className="text-foreground min-w-0 [overflow-wrap:anywhere]">{l.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-muted-foreground text-sm">No email or phone.</p>
      )}
    </div>
  );
}

/** Each place the person runs: the place, then role, how it was proved and since when. */
function PlaceLines({ places }: { places: Manager[] }) {
  return (
    <ul className="divide-border border-border bg-muted/30 divide-y rounded-xl border">
      {places.map((m) => (
        <li key={m.id} className="flex flex-col gap-1 px-3 py-2.5">
          <PlaceDoor
            href={businessPlaceHref(m.placeId, "admin")}
            className={`text-foreground w-fit min-w-0 rounded-sm font-medium break-words underline-offset-2 hover:underline ${FOCUS_RING_CLASS}`}
          >
            {m.place}
          </PlaceDoor>
          <p className="type-label text-muted-foreground">
            {[
              m.role ? humanizeCode(m.role) : null,
              m.method ? `Proved by ${METHOD[m.method] ?? humanizeCode(m.method)}` : null,
              `Since ${formatShortDate(m.verifiedAt ?? m.createdAt)}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </li>
      ))}
    </ul>
  );
}

/** A person matches when their name, member number, email, phone or one of
 *  their places holds the words typed. */
function matches(p: Person, needle: string): boolean {
  return [p.name, p.code, p.code?.replace("-", ""), p.email, p.phone, ...p.places.map((m) => m.place)]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .includes(needle);
}

export function ManagersClient({ people }: { people: Person[] }) {
  const [q, setQ] = useState("");
  const needle = q.trim().replace(/^[@#]/, "").trim().toLowerCase();
  const shown = useMemo(() => (needle ? people.filter((p) => matches(p, needle)) : people), [people, needle]);
  return (
    <div className="mt-4 flex flex-col gap-4">
      <SearchField label="Search" value={q} onChange={setQ} placeholder="Name, member number, email, phone or place" />
      {shown.length === 0 ? (
        <EmptyState>{needle ? "No one matches that search." : "No one manages a place yet."}</EmptyState>
      ) : (
        <>
          {needle ? (
            <p className="type-label text-muted-foreground" aria-live="polite">
              {formatCount(shown.length)} of {formatCount(people.length)} shown
            </p>
          ) : null}
          <ul className="divide-border border-border divide-y border-t" data-admin-managers>
            {shown.map((p) => (
              <li key={p.consumerId} className="grid grid-cols-1 gap-3 py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-6">
                <PersonCell p={p} />
                <PlaceLines places={p.places} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
