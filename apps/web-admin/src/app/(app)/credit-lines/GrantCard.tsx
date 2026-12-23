"use client";

// Approvals › All places › Grant capacity: any amount in the place's own
// currency, live at once, with a required note. The escape hatch for what the
// catalog does not cover (admin-credit-line-grant). While the Special door is
// on (MESITA-7725) it also grants Future Sales capacity, which is how a pilot
// place gets its first: the Kind box says which, and the other never moves.
// While nobody knows whether that door is on, nothing is granted.

import { useState } from "react";
import { PlusCircleIcon } from "@phosphor-icons/react";
import { Button, ConfirmDialog, SectionCard, SelectField, TextField } from "@/components/admin-ui";
import { money } from "@/lib/format";
import { grantCreditLine, type AdminCreditPlace, type CapacityKind } from "./actions";

export function GrantCard({ places, changed, special = false, specialUnknown = false }: { places: AdminCreditPlace[]; changed: (message: string) => Promise<void>; special?: boolean; specialUnknown?: boolean }) {
  const [placeId, setPlaceId] = useState("");
  const [picked, setPicked] = useState<CapacityKind>("standard");
  // A picked Special stays Special when the page stops reading it: Grant is off
  // until the admin picks again, never turned into a balance limit.
  const kind = picked;
  const showKind = special || picked === "special";
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState(false);
  const place = places.find((p) => p.place_id === placeId) ?? null;
  const cents = Math.round(Number(amount.replace(/,/g, "")) * 100);
  const valid = !specialUnknown && (special || kind === "standard") && !!place && Number.isFinite(cents) && cents > 0 && note.trim().length > 0;

  const grant = async () => {
    if (!place) return;
    const r = await grantCreditLine(place.place_id, cents, note.trim(), kind);
    if (!r.ok) throw new Error(r.error);
    setAsking(false);
    setAmount("");
    setNote("");
    await changed(`Granted. ${place.place_name}'s ${kind === "special" ? "Future Sales capacity" : "Prepaid capacity"} is ${money(r.limit_after_cents, place.currency)}.`);
  };

  return (
    <SectionCard icon={<PlusCircleIcon aria-hidden />} title="Grant capacity">
      <div className={showKind ? "grid gap-ds-lg sm:grid-cols-4" : "grid gap-ds-lg sm:grid-cols-3"}>
        <SelectField label="Place" value={placeId} onChange={setPlaceId}>
          <option value="">Choose a place</option>
          {places.map((p) => (
            <option key={p.place_id} value={p.place_id}>{`${p.place_name || p.place_id} (${p.currency})`}</option>
          ))}
        </SelectField>
        {showKind ? (
          <SelectField label="Kind" value={picked} onChange={(v) => setPicked(v === "special" ? "special" : "standard")}>
            <option value="standard">Prepaid capacity</option>
            <option value="special" disabled={!special}>{special ? "Future Sales capacity" : "Future Sales capacity (off now)"}</option>
          </SelectField>
        ) : null}
        <TextField label={`Amount${place ? ` (${place.currency})` : ""}`} inputMode="decimal" value={amount} onChange={setAmount} placeholder="10,000" />
        <TextField label="Note" value={note} onChange={setNote} maxLength={500} placeholder="Why" />
      </div>
      <div className="mt-ds-lg flex justify-end">
        <Button disabled={!valid} onClick={() => setAsking(true)}>
          Grant
        </Button>
      </div>
      <ConfirmDialog
        open={asking}
        title={kind === "special" ? "Grant this Future Sales capacity?" : "Grant this Prepaid capacity?"}
        body={
          !place
            ? ""
            : kind === "special"
            ? `${place.place_name}: ${money(cents, place.currency)} more Future Sales capacity, live at once. Prepaid capacity does not move.`
            : `${place.place_name}: ${money(cents, place.currency)} more, live at once. The limit goes from ${money(place.limit_cents, place.currency)} to ${money((place.limit_cents ?? 0) + cents, place.currency)}. It never changes the place's fee.`
        }
        confirmLabel="Grant"
        onConfirm={grant}
        onCancel={() => setAsking(false)}
      />
    </SectionCard>
  );
}
