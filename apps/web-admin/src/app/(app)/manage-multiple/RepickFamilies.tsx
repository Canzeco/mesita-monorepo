"use client";

// Re-pick families (MESITA-4238): re-runs the careful family prompt on every
// place, five at a time, through admin-families-repick. A dry run first
// says what a run would touch; the run then walks the catalog by cursor,
// retries a failed batch once, and can resume after a reload. Writes go
// through the RPC that keeps an undo row per place.

import { RefreshCw } from "lucide-react";
import { createPortal } from "react-dom";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button, ConfirmDialog, Notice, SectionCard } from "@/components/admin-ui";
import { repickFamilies, type RepickReply, type RepickRow } from "./actions";

/** Where the run's card shows: an empty box the layout puts above the list. */
export const REPICK_SLOT_ID = "repick-families";

const RESUME_KEY = "mesita.repickFamilies.resume";

/** Where a run stopped. `counts` tallies the settled rows of the batches
 *  before the cursor and `failed` keeps their failed rows, so a resumed
 *  run's figures cover the whole run and Retry still reaches those places. */
type Resume = {
  runId: string;
  cursor: string;
  done: number;
  total?: number;
  counts?: Record<string, number>;
  failed?: RepickRow[];
};

/** One run at a time, even across a remount while a batch is in flight. */
let running = false;

/** A call that never reaches the server is a failed batch, not a stuck card. */
const repick = (body: Parameters<typeof repickFamilies>[0]): ReturnType<typeof repickFamilies> =>
  repickFamilies(body).catch((e) => ({ ok: false, error: e instanceof Error ? e.message : String(e) }));

function readResume(): Resume | null {
  try {
    const raw = window.localStorage.getItem(RESUME_KEY);
    const v = raw ? (JSON.parse(raw) as Resume) : null;
    if (!v || typeof v.runId !== "string" || typeof v.cursor !== "string") return null;
    // A record from before counts rode along still resumes, its figures
    // starting at this session.
    const counts = v.counts && typeof v.counts === "object" ? v.counts : undefined;
    const failed = Array.isArray(v.failed) ? v.failed : undefined;
    return { ...v, counts, failed };
  } catch {
    return null;
  }
}

function writeResume(v: Resume | null) {
  try {
    if (v) window.localStorage.setItem(RESUME_KEY, JSON.stringify(v));
    else window.localStorage.removeItem(RESUME_KEY);
    window.dispatchEvent(new StorageEvent("storage", { key: RESUME_KEY }));
  } catch {
    // Storage blocked: resume is a convenience, the run itself is unaffected.
  }
}

function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
}

let lastRaw: string | null = null;
let lastValue: Resume | null = null;
function snapshotResume(): Resume | null {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(RESUME_KEY);
  } catch {
    raw = null;
  }
  if (raw !== lastRaw) {
    lastRaw = raw;
    lastValue = readResume();
  }
  return lastValue;
}

const LABEL: Record<string, string> = {
  to_process: "To re-pick",
  owned: "Skipped: edited by a person",
  generating: "Skipped: a build is running",
  category_disabled: "Skipped: category not on Mesita",
  written: "Written",
  "kept:unchanged": "Kept: same families",
  "kept:no_usable_reply": "Kept (model gave no usable families)",
  "kept:unknown_slug": "Kept: model named unknown families",
};

function label(key: string): string {
  if (LABEL[key]) return LABEL[key];
  const [outcome, reason] = key.split(":");
  return reason ? `${outcome[0].toUpperCase()}${outcome.slice(1)}: ${reason.replaceAll("_", " ")}` : key;
}

function addCounts(into: Record<string, number>, from: Record<string, number>) {
  for (const [k, n] of Object.entries(from)) into[k] = (into[k] ?? 0) + n;
}

/** The server's count keys (`outcome` or `outcome:reason`), worked out from
 *  rows, so a retried row moves from failed to its new outcome. */
function countRows(rows: RepickRow[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    const k = r.reason ? `${r.outcome}:${r.reason}` : r.outcome;
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

/** Per-family before → after over the written rows. */
function familyDeltas(rows: RepickRow[]): [string, number, number][] {
  const before = new Map<string, number>();
  const after = new Map<string, number>();
  for (const r of rows) {
    if (r.outcome !== "written") continue;
    for (const f of r.before ?? []) before.set(f, (before.get(f) ?? 0) + 1);
    for (const f of r.after ?? []) after.set(f, (after.get(f) ?? 0) + 1);
  }
  const keys = [...new Set([...before.keys(), ...after.keys()])];
  return keys
    .map((k): [string, number, number] => [k, before.get(k) ?? 0, after.get(k) ?? 0])
    .sort((a, b) => (b[1] - b[2]) - (a[1] - a[2]) || a[0].localeCompare(b[0]));
}

/** The band's button, and the card a run (or one left half done) reports in. */
export function RepickFamilies() {
  const resume = useSyncExternalStore(subscribe, snapshotResume, () => null);
  const [dry, setDry] = useState<RepickReply | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  // Settled tallies a resumed run carries from before the reload; its rows
  // are gone, so they ride beside `rows` rather than inside it.
  const [carried, setCarried] = useState<Record<string, number>>({});
  const [rows, setRows] = useState<RepickRow[]>([]);
  const counts = useMemo(() => {
    const c = { ...carried };
    addCounts(c, countRows(rows));
    return c;
  }, [carried, rows]);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  async function dryRun() {
    setBusy(true);
    setError(null);
    const r = await repick({ dryRun: true });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setDry(r.data);
    setConfirming(true);
  }

  async function run(start: Resume | null, total: number | undefined) {
    setConfirming(false);
    if (running) return setError("The last batch is still finishing. Try again in a moment.");
    running = true;
    setBusy(true);
    setError(null);
    // A resumed run starts from what the record carried: the settled
    // tallies, and the failed rows Retry still needs.
    const carriedCounts = { ...(start?.counts ?? {}) };
    const all: RepickRow[] = [...(start?.failed ?? [])];
    setCarried(carriedCounts);
    setRows([...all]);
    let cursor = start?.cursor ?? null;
    let runId = start?.runId;
    let done = start?.done ?? 0;
    // Resume exists once a record does: the one this run resumed, or one a
    // successful batch wrote.
    let resumable = start !== null;
    for (;;) {
      let r = await repick({ cursor, run_id: runId, batch: 5 });
      if (!r.ok && alive.current) r = await repick({ cursor, run_id: runId, batch: 5 });
      if (!r.ok) {
        setError(
          `Batch at cursor ${cursor ?? "start"} failed twice: ${r.error}.` +
            (resumable ? " Resume continues from here." : ""),
        );
        break;
      }
      runId = r.data.run_id;
      all.push(...r.data.rows);
      done += r.data.rows.length;
      setRows([...all]);
      setProgress({ done, total: total ?? done });
      if (r.data.done || !r.data.next_cursor) {
        writeResume(null);
        break;
      }
      cursor = r.data.next_cursor;
      const settled = { ...carriedCounts };
      addCounts(settled, countRows(all.filter((x) => x.outcome !== "failed")));
      writeResume({
        runId,
        cursor,
        done,
        total,
        counts: settled,
        failed: all.filter((x) => x.outcome === "failed"),
      });
      resumable = true;
      // Left the page: the batch is saved, Resume continues from here.
      if (!alive.current) break;
    }
    running = false;
    setBusy(false);
  }

  async function retryFailed() {
    const ids = rows.filter((r) => r.outcome === "failed").map((r) => r.place_id);
    if (!ids.length) return;
    setBusy(true);
    setError(null);
    for (let i = 0; i < ids.length; i += 50) {
      const r = await repick({ place_ids: ids.slice(i, i + 50) });
      if (!r.ok) {
        setError(r.error);
        break;
      }
      const retried = new Map(r.data.rows.map((x) => [x.place_id, x]));
      setRows((prev) => prev.map((x) => retried.get(x.place_id) ?? x));
      // A paused run's record carries these failed rows too: a place that
      // retried into another outcome leaves its failed list for the tallies.
      const saved = readResume();
      if (saved?.failed?.length) {
        const settledNow = saved.failed
          .map((x) => retried.get(x.place_id))
          .filter((x): x is RepickRow => !!x && x.outcome !== "failed");
        if (settledNow.length) {
          const gone = new Set(settledNow.map((x) => x.place_id));
          const counts = { ...(saved.counts ?? {}) };
          addCounts(counts, countRows(settledNow));
          writeResume({ ...saved, counts, failed: saved.failed.filter((x) => !gone.has(x.place_id)) });
        }
      }
    }
    setBusy(false);
  }

  const failed = rows.filter((r) => r.outcome === "failed");
  const deltas = familyDeltas(rows);
  const toProcess = dry?.counts.to_process ?? 0;

  const canResume = resume !== null && !busy;
  const card =
    canResume || error !== null || progress !== null || rows.length > 0 ? (
      <SectionCard
        icon={<RefreshCw />}
        title="Re-pick families"
        subtitle="Lists a person edited are never touched; each change keeps an undo row."
      >
        <div className="flex flex-wrap gap-2 empty:hidden">
          {canResume ? (
            <Button tone="secondary" onClick={() => run(resume, resume.total)}>
              Resume run ({resume.done} done)
            </Button>
          ) : null}
          {failed.length > 0 && !busy ? (
            <Button tone="secondary" onClick={retryFailed}>
              Retry {failed.length} failed
            </Button>
          ) : null}
        </div>

        {error ? <Notice className="mt-3">{error}</Notice> : null}

        {progress ? (
          <p className="text-muted-foreground mt-3 text-sm tabular-nums">
            {progress.done} of {progress.total} places
          </p>
        ) : null}

        {Object.keys(counts).length > 0 ? (
          <ul className="mt-3 divide-y divide-border text-sm">
            {Object.entries(counts).sort().map(([k, n]) => (
              <li key={k} className="flex justify-between py-1.5">
                <span>{label(k)}</span>
                <span className="tabular-nums">{n}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {deltas.length > 0 ? (
          <ul className="mt-3 divide-y divide-border text-sm">
            {deltas.map(([f, b, a]) => (
              <li key={f} className="flex justify-between py-1.5">
                <span>{f}</span>
                <span className="tabular-nums">{b} → {a}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {rows.some((r) => r.reason === "category_disabled") ? (
          <ul className="text-muted-foreground mt-3 text-sm">
            {rows.filter((r) => r.reason === "category_disabled").map((r) => (
              <li key={r.place_id}>{r.name} — {r.main_category ?? "no category"}</li>
            ))}
          </ul>
        ) : null}
      </SectionCard>
    ) : null;
  // Only a browser has a card to show, so the slot is always there by then.
  const slot = card ? document.getElementById(REPICK_SLOT_ID) : null;

  return (
    <>
      <Button tone="secondary" onClick={dryRun} pending={busy} disabled={busy}>
        Re-pick families
      </Button>
      {card && slot ? createPortal(card, slot) : null}
      <ConfirmDialog
        open={confirming}
        busy={busy}
        title="Re-pick families"
        body={
          dry ? (
            <div className="space-y-1 text-sm">
              <p>{toProcess} places get a fresh pick, about {toProcess} model calls.</p>
              {Object.entries(dry.counts).filter(([k]) => k !== "to_process").map(([k, n]) => (
                <p key={k} className="text-muted-foreground">{label(k)}: {n}</p>
              ))}
              {(dry.counts.generating ?? 0) > 0 ? (
                <p>Wait until no build is running, then try again.</p>
              ) : null}
            </div>
          ) : null
        }
        // With an Enrich running the dialog is a notice: its button only closes.
        confirmLabel={(dry?.counts.generating ?? 0) > 0 ? "Close" : "Re-pick"}
        onConfirm={() => {
          if ((dry?.counts.generating ?? 0) > 0) return setConfirming(false);
          return run(null, dry?.total);
        }}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
