"use client";

// The place's waiter codes, one per waiter (Pato, MESITA-5218: "enable to create
// multiple codes, each with one associated waiter name"). Mesita makes each code
// at random ("that way you avoid stupid 123456"), always shown to the owner
// (MESITA-4886). The waiter types only the code; the visit shows its name.
// Every bill needs a code (MESITA-5076). Instant, not under Save changes: these
// are actions. The server refuses editors.

import { useState } from "react";
import { setWaiter, type StaffCode, type WaiterAction } from "@/lib/business-api";
import { FOCUS_RING_CLASS, PILL_BUTTON_CLASS, TOUCH_TARGET_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { attempt } from "@/lib/attempt";

const ROW = "border-border flex items-center justify-between gap-4 border-t px-5 py-3.5 sm:px-6";
const NAME_MAX = 40;
/** Grey, not black: removing is the lesser action. */
const QUIET = `bg-muted text-foreground inline-flex items-center rounded-full font-semibold transition hover:opacity-90 disabled:opacity-60 ${FOCUS_RING_CLASS} ${TOUCH_TARGET_CLASS}`;

const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

export function WaiterCodes({
  placeId,
  initialCodes,
  canEdit,
  onError,
}: {
  placeId: string;
  initialCodes: StaffCode[];
  canEdit: boolean;
  onError: (error: string | null) => void;
}) {
  const [codes, setCodes] = useState(initialCodes);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(body: WaiterAction) {
    if (busy) return null;
    setBusy(true);
    onError(null);
    const r = await attempt(setWaiter(placeId, body));
    setBusy(false);
    if (r.ok) return r.data;
    onError(r.error);
    return null;
  }

  async function add() {
    const n = name.trim();
    if (!n) return;
    const r = await run({ action: "add", name: n });
    if (r?.waiter) {
      const w = r.waiter;
      setCodes((cs) => [...cs, w]);
      setName("");
    }
  }

  async function newCode(w: StaffCode) {
    if (w.code && !window.confirm(`Make a new code for ${w.name}? The old one stops working now.`)) return;
    const r = await run({ action: "new_code", waiter_id: w.id });
    if (r?.waiter) {
      const next = r.waiter;
      setCodes((cs) => cs.map((c) => (c.id === next.id ? next : c)));
    }
  }

  async function remove(w: StaffCode) {
    if (!window.confirm(`Remove ${w.name}'s code? It stops working now.`)) return;
    if (await run({ action: "remove", waiter_id: w.id })) setCodes((cs) => cs.filter((c) => c.id !== w.id));
  }

  if (!canEdit) {
    return <p className="text-muted-foreground border-border border-t px-5 py-3 text-sm sm:px-6">Only the owner sees the codes.</p>;
  }
  return (
    <div className="text-sm" data-waiter-codes>
      <div className="border-border border-t px-5 pt-3.5 pb-1 sm:px-6">
        <span className="block text-base font-medium">Waiter codes</span>
        <span className="text-muted-foreground block">
          {codes.length
            ? "One per waiter. They scan the guest's QR and type their code; the visit shows their name."
            : "No codes yet. Without one, nobody can send bills."}
        </span>
      </div>
      {codes.map((w) => (
        <div key={w.id} className={ROW} data-waiter-code>
          <span className="min-w-0 truncate text-base">{w.name}</span>
          <span className="flex shrink-0 items-center gap-3">
            {w.code ? <span className="text-2xl font-semibold tracking-wider tabular-nums select-all">{spaced(w.code)}</span> : null}
            <button type="button" className={cn(PILL_BUTTON_CLASS, "h-10 shrink-0 px-4 text-sm whitespace-nowrap")} disabled={busy} onClick={() => void newCode(w)}>
              New code
            </button>
            <button type="button" className={cn(QUIET, "h-10 shrink-0 px-4 text-sm whitespace-nowrap")} disabled={busy} onClick={() => void remove(w)}>
              Remove
            </button>
          </span>
        </div>
      ))}
      <form
        className={ROW}
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <input
          className="border-border bg-background h-10 min-w-0 flex-1 rounded-xl border px-3 text-base"
          placeholder="Waiter's name"
          aria-label="Waiter's name"
          maxLength={NAME_MAX}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className={cn(PILL_BUTTON_CLASS, "h-10 shrink-0 px-4 text-sm whitespace-nowrap")} disabled={busy || !name.trim()}>
          Add code
        </button>
      </form>
    </div>
  );
}
