"use client";

// Places › Credit Lines › Closures (MESITA-7097):
//
//   Places to check  guests reported them closed, or Google calls them
//                    closed. Staff look, then Close place or Still open.
//   Closed places    hidden and selling nothing, with the credit guests still
//                    hold at each. Mesita refunds none of it (MESITA-7114).

import { useEffect, useState } from "react";
import { DoorIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  Notice,
  SectionCard,
  Spinner,
} from "@/components/admin-ui";
import { formatShortDate, money } from "@/lib/format";
import { dismissClosedReports, listClosures, type Closures, type PlaceToCheck } from "./actions";
import { ClosePlace } from "./PlaceActions";

/** Why a place is on the list: "2 guest reports since Dec 4, 2026 · Google: closed for good". */
function whyText(p: PlaceToCheck): string {
  const reports = p.reports > 0
    ? `${p.reports} guest ${p.reports === 1 ? "report" : "reports"}${p.first_report_at ? ` since ${formatShortDate(p.first_report_at)}` : ""}`
    : null;
  const google = p.google === "CLOSED_PERMANENTLY" ? "Google: closed for good" : p.google === "CLOSED_TEMPORARILY" ? "Google: closed for now" : null;
  return [reports, google].filter(Boolean).join(" · ");
}

export function ClosuresTab() {
  const [state, setState] = useState<{ data: Closures } | { error: string } | null>(null);
  const [reads, setReads] = useState(0);
  const [asking, setAsking] = useState<PlaceToCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    let on = true;
    listClosures().then(
      (r) => { if (on) setState(r.ok ? { data: r } : { error: r.error }); },
      (e) => { if (on) setState({ error: e instanceof Error ? e.message : String(e) }); },
    );
    return () => { on = false; };
  }, [reads]);

  const ask = (place: PlaceToCheck) => {
    setError(null);
    setDone(null);
    setAsking(place);
  };
  const changed = async (message: string) => {
    setDone(message);
    setReads((n) => n + 1);
  };

  const confirm = async () => {
    if (!asking) return;
    setError(null);
    setBusy(true);
    try {
      const r = await dismissClosedReports(asking.place_id);
      if (!r.ok) return setError(r.error);
      setAsking(null);
      await changed(`${asking.place_name} stays open. Its reports are answered.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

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
  const { check, closed } = state.data;

  return (
    <>
      {done ? <Notice tone="success">{done}</Notice> : null}

      <SectionCard icon={<MagnifyingGlassIcon aria-hidden />} title="Places to check" subtitle="Guests reported them closed, or Google says so. Call the place before you close it: a report alone changes nothing.">
        <div className="mt-4">
          {check.length === 0 ? <EmptyState>No place to check.</EmptyState> : (
            <ul className="divide-border flex flex-col divide-y">
              {check.map((p) => (
                <li key={p.place_id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 text-sm">
                    <div className="font-semibold break-words">{p.place_name || p.place_id}</div>
                    <div className="text-muted-foreground">{whyText(p)}</div>
                    <div className="text-muted-foreground">{`Guests hold ${money(p.owed_cents, p.currency)} there.`}</div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {p.reports > 0 ? <Button tone="ghost" size="sm" onClick={() => ask(p)}>Still open</Button> : null}
                    <ClosePlace placeId={p.place_id} placeName={p.place_name || p.place_id} outstandingCents={p.owed_cents} currency={p.currency} closed={null} onChanged={changed} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SectionCard>

      <SectionCard icon={<DoorIcon aria-hidden />} title="Closed places" subtitle="Hidden from guests, selling nothing. One that ever signed a Credit Account stays closed: it can't be deleted.">
        <div className="mt-4">
          {closed.length === 0 ? <EmptyState>No closed places.</EmptyState> : (
            <ul className="divide-border flex flex-col divide-y">
              {closed.map((p) => (
                <li key={p.place_id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 text-sm">
                    <div className="font-semibold break-words">{p.place_name || p.place_id}</div>
                    <div className="text-muted-foreground break-words">{[`Closed ${formatShortDate(p.closed_at)}`, p.closed_note].filter(Boolean).join(" · ")}</div>
                  </div>
                  <span className="text-muted-foreground text-sm tabular-nums">{p.owed_cents > 0 ? `Guests hold ${money(p.owed_cents, p.currency)}` : "No guest holds credit"}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SectionCard>

      <ConfirmDialog
        open={asking !== null}
        busy={busy}
        error={error}
        title="Still open?"
        body={asking ? <p className="text-sm">{`Guests reported ${asking.place_name} closed. You checked and it is open: the reports leave this list and nothing changes for the place.`}</p> : null}
        confirmLabel="Still open"
        onConfirm={confirm}
        onCancel={() => setAsking(null)}
      />
    </>
  );
}
