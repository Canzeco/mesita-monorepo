"use client";

// Revisions › Approvals › Closures (MESITA-7097), one table (MESITA-7449):
// places to check first (guests reported them closed, or Google calls them
// closed), then closed ones, with the credit guests still hold at each.
// Mesita refunds none of it (MESITA-7114). Review answers one: Still open or
// Close place. A closed place is reopened under All places.

import { useEffect, useState } from "react";
import { DoorIcon } from "@phosphor-icons/react";
import { Button, Chip, EmptyState, Notice, ReviewDialog, Spinner, TextAreaField } from "@/components/admin-ui";
import { ObjectTable, type ObjectColumn } from "@/components/ObjectTable";
import { PlaceName } from "@/components/PlaceName";
import { formatShortDate, money } from "@/lib/format";
import { closePlace, dismissClosedReports, listClosures, type Closures, type PlaceToCheck } from "./actions";
import { CLOSE_DOES, closeNoteRefusal, closeOwesText } from "./PlaceActions";

/** Why a place is on the list: "2 guest reports since Dec 4, 2026 · Google: closed for good". */
function whyText(p: PlaceToCheck): string {
  const reports = p.reports > 0
    ? `${p.reports} guest ${p.reports === 1 ? "report" : "reports"}${p.first_report_at ? ` since ${formatShortDate(p.first_report_at)}` : ""}`
    : null;
  const google = p.google === "CLOSED_PERMANENTLY" ? "Google: closed for good" : p.google === "CLOSED_TEMPORARILY" ? "Google: closed for now" : null;
  return [reports, google].filter(Boolean).join(" · ");
}

type Row = ({ state: "check" } & PlaceToCheck) | ({ state: "closed" } & Closures["closed"][number]);

const COLUMNS: readonly ObjectColumn<Row>[] = [
  { label: "Place", cell: (p) => <PlaceName id={p.place_id}>{p.place_name || p.place_id}</PlaceName> },
  { label: "State", cell: (p) => (p.state === "check" ? <Chip tone="warning">To check</Chip> : <Chip>Closed</Chip>) },
  { label: "Why", wrap: true, cell: (p) => (p.state === "check" ? whyText(p) : p.closed_note) },
  { label: "Guests hold", numeric: true, cell: (p) => money(p.owed_cents, p.currency) },
  { label: "Closed", cell: (p) => (p.state === "closed" ? formatShortDate(p.closed_at) : null) },
];

const words = (p: Row) => [p.place_name, p.state === "check" ? "To check" : "Closed"];

export function ClosuresTab() {
  const [state, setState] = useState<{ data: Closures } | { error: string } | null>(null);
  const [reads, setReads] = useState(0);
  const [open, setOpen] = useState<PlaceToCheck | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    let on = true;
    listClosures().then(
      (r) => { if (on) setState(r.ok ? { data: r } : { error: r.error }); },
      (e) => { if (on) setState({ error: e instanceof Error ? e.message : String(e) }); },
    );
    return () => { on = false; };
  }, [reads]);

  if (!state) return <Spinner label="Reading closures" />;
  if ("error" in state) {
    return (
      <>
        <Notice>{`Couldn't load closures: ${state.error}`}</Notice>
        <EmptyState action={<Button tone="secondary" onClick={() => { setState(null); setReads((n) => n + 1); }}>Try again</Button>}>
          Nothing here can be decided until the list loads.
        </EmptyState>
      </>
    );
  }
  const rows: Row[] = [...state.data.check.map((p) => ({ state: "check" as const, ...p })), ...state.data.closed.map((p) => ({ state: "closed" as const, ...p }))];

  return (
    <>
      {done ? <Notice tone="success">{done}</Notice> : null}
      <ObjectTable
        icon={<DoorIcon aria-hidden />}
        title="Closures"
        rows={rows}
        rowKey={(p) => `${p.state}:${p.place_id}`}
        columns={COLUMNS}
        action={(p) =>
          p.state === "check" ? (
            <Button size="sm" onClick={() => { setDone(null); setOpen(p); }}>
              Review
            </Button>
          ) : null
        }
        words={words}
        placeholder="Place or state"
        empty="No place to check, and none closed."
        loadError={null}
      />
      {open ? (
        <ClosureDialog
          key={open.place_id}
          p={open}
          onClose={() => setOpen(null)}
          onDone={(message) => {
            setOpen(null);
            setDone(message);
            setReads((n) => n + 1);
          }}
        />
      ) : null}
    </>
  );
}

function ClosureDialog({ p, onClose, onDone }: { p: PlaceToCheck; onClose: () => void; onDone: (message: string) => void }) {
  const [note, setNote] = useState("");
  const name = p.place_name || p.place_id;
  const stillOpen = async () => {
    const r = await dismissClosedReports(p.place_id);
    if (!r.ok) throw new Error(r.error);
    onDone(`${name} stays open. Its reports are answered.`);
  };
  const close = async () => {
    const refusal = closeNoteRefusal(note);
    if (refusal) throw new Error(refusal);
    const r = await closePlace(p.place_id, note.trim());
    if (!r.ok) throw new Error(r.error);
    onDone(`${name} is closed and hidden. Voucher sales and Pay Bill stopped.`);
  };
  return (
    <ReviewDialog
      title={`Did ${name} close?`}
      onClose={onClose}
      actions={[...(p.reports > 0 ? [{ label: "Still open", tone: "secondary" as const, run: stillOpen }] : []), { label: "Close place", tone: "danger", run: close }]}
    >
      <p>{`${whyText(p)}. Call the place first.`}</p>
      <p>{closeOwesText(name, p.owed_cents, p.currency)}</p>
      <p>{CLOSE_DOES}</p>
      <TextAreaField label="Note, if you close it (why Mesita closes the place)" rows={2} maxLength={500} value={note} onChange={setNote} />
    </ReviewDialog>
  );
}
