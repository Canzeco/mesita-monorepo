"use client";

import { useState } from "react";
import { AlertTriangle, Store, UserX } from "lucide-react";
import { Button, Chip, ConfirmDialog, Notice, SectionCard, TextField } from "@/components/admin-ui";
import { continueStoragePurge, resetDatabase, type PurgeStatus } from "./actions";
import { JobsCards } from "./JobsCards";

// Manage Database — database-wide operator actions. The page chrome
// (container + header) lives in page.tsx; this renders the cards. Today: reset the
// environment (moved here from Admins 2026-07-26). Super-admins only.

// Must match the EF's CONFIRM_PHRASE.
const CONFIRM_PHRASE = "RESET";

// The EF wipes the DB in one call but purges storage a time-budgeted slice at
// a time, so one press can take several round trips. This is the ceiling on
// them: at ~20s and thousands of files per slice it is far past any real
// catalog, and it means a bucket that somehow refills can't spin forever.
const MAX_PURGE_PASSES = 60;

// The page's hierarchy: the one live action (Reset, the danger card) leads;
// the two actions that are not built yet sit under their own label below it,
// side by side from md, so they never read as part of the reset.
export function ManageDatabaseClient({ purge }: { purge: PurgeStatus | null }) {
  return (
    <>
      <ResetCard purge={purge} />
      <JobsCards />
      <section aria-labelledby="db-coming-later" className="flex flex-col gap-3">
        <h2 id="db-coming-later" className="type-eyebrow text-muted-foreground">
          Coming later
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          <SoonCard
            icon={UserX}
            title="Delete consumer"
            line="Remove one guest and everything that is theirs, without resetting the rest."
          />
          <SoonCard
            icon={Store}
            title="Delete place"
            line="Remove one place and everything that hangs off it, without resetting the rest."
          />
        </div>
      </section>
    </>
  );
}

// Delete consumer and Delete place are Soon on purpose, and stay Soon until
// the far future (Pato, 2026-11-14: put them as soon, no Linear issue). Each
// one is a cascade across most of the schema: a consumer owns visits, saves,
// views, reservations, credits, payments and a Stripe customer; a place owns
// its profile, photos and menus in storage, ownership, Premier, Stripe Connect
// account, charges, vouchers and every guest row that points at it. Doing that
// right means a new EF per verb, a money-safe RPC (no partial deletes: money
// rows are append-only), pgTAP for every table it touches, storage purges like
// Reset's, ef-caller-acl and dropped-table guards, and CI pipeline work to
// test it on a live-shaped database. Far too much for what the buttons buy
// today; Reset database above covers the operator's need. The buttons render,
// disabled, so the page says what is coming. Wire nothing to them. They wear
// the secondary tone and say their verb: on this page only the live reset is
// red, so a disabled button never reads as a destructive one that works.
function SoonCard({
  icon: Icon,
  title,
  line,
}: {
  icon: typeof UserX;
  title: string;
  line: string;
}) {
  return (
    <SectionCard icon={<Icon />} title={title} subtitle={line} right={<Chip>Soon</Chip>}>
      <div className="mt-4">
        <Button tone="secondary" disabled className="w-full sm:w-auto">
          Delete
        </Button>
      </div>
    </SectionCard>
  );
}

// One inner well of the reset card: a group label over a short list.
function ScopeList({ label, items }: { label: string; items: string[] }) {
  return (
    <div className="border-border bg-background flex min-w-0 flex-col gap-2 rounded-xl border p-4">
      <h3 className="type-eyebrow text-muted-foreground">{label}</h3>
      <ul className="text-muted-foreground flex list-disc flex-col gap-1 pl-4 text-sm leading-relaxed">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

type PurgeOutcome = {
  purged: number;
  remaining: number;
  /** Why the drain stopped short, or null when every file is gone. */
  stoppedBecause: string | null;
};

// Drains storage only: `continueStoragePurge` never touches the database.
// MESITA-3590: a stalled purge is resumed through this, never by pressing
// Reset again — that would wipe everything created since the first reset.
async function drainStorage(
  confirmPhrase: string,
  onProgress: (purged: number, remaining: number) => void,
  start: { purged: number; remaining: number; done: boolean; error: string | null },
): Promise<PurgeOutcome> {
  let purged = start.purged;
  let remaining = start.remaining;
  if (start.error) return { purged, remaining, stoppedBecause: start.error };
  let done = start.done;
  let passes = 0;
  while (!done) {
    if (passes >= MAX_PURGE_PASSES) {
      return { purged, remaining, stoppedBecause: `stopped after ${passes} passes` };
    }
    onProgress(purged, remaining);
    const r = await continueStoragePurge(confirmPhrase);
    passes += 1;
    if (!r.ok) return { purged, remaining, stoppedBecause: r.error };
    purged += r.purgedStorageObjects;
    remaining = r.remainingStorageObjects;
    if (r.storagePurgeError) {
      return { purged, remaining, stoppedBecause: r.storagePurgeError };
    }
    done = r.storageDone;
  }
  return { purged, remaining, stoppedBecause: null };
}

function ResetCard({ purge }: { purge: PurgeStatus | null }) {
  const unfinished = purge?.unfinished === true;
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(
    unfinished
      ? `An earlier reset emptied the database but left ${purge.remaining} stored file(s). ` +
          `Type ${CONFIRM_PHRASE} and press "Finish clearing files" to remove them; do not reset again.`
      : null,
  );
  const [error, setError] = useState<string | null>(null);
  const [stripeLeft, setStripeLeft] = useState<string[]>([]);
  // Set once a reset committed but files are still there, by this page's own
  // reset or, after a reload, by the server's status read (MESITA-6015): the
  // card then offers "Finish clearing files" instead of another full reset.
  const [filesPending, setFilesPending] = useState(unfinished);
  // The typed phrase arms the button; the dialog is the last step before the wipe.
  const [askReset, setAskReset] = useState(false);

  const armed = confirm === CONFIRM_PHRASE;

  function showProgress(purged: number, remaining: number) {
    setProgress(
      `Database emptied. Clearing stored files — ${purged} done, ${remaining} to go…`,
    );
  }

  function reportPurge(outcome: PurgeOutcome) {
    setProgress(null);
    if (outcome.stoppedBecause) {
      setFilesPending(true);
      setWarning(
        `Clearing stored files stopped (${outcome.stoppedBecause}) with ` +
          `${outcome.remaining} file(s) left. The database is reset. ` +
          `Type ${CONFIRM_PHRASE} and press "Finish clearing files" to remove the rest. ` +
          `It does not reset the database again, but it deletes every stored file, ` +
          `including photos and menus of places added since the reset.`,
      );
    } else {
      setFilesPending(false);
      setWarning(null);
    }
  }

  async function onReset() {
    if (!armed || busy || filesPending) return;
    setBusy(true);
    setProgress(null);
    setResult(null);
    setWarning(null);
    setError(null);
    setStripeLeft([]);
    // Becomes true once the wipe committed, so a later throw says so.
    let committed = false;

    try {
      // The only call that wipes the database. Everything after drains files.
      const r = await resetDatabase(confirm);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      // The database IS reset from here on. Until the drain finishes, the
      // card offers only "Finish clearing files", so a purge that throws
      // (network drop, function timeout) never leads back to a second wipe.
      committed = true;
      setFilesPending(true);
      setWarning(
        `The database is reset. If clearing stored files stops, type ${CONFIRM_PHRASE} ` +
          `and press "Finish clearing files"; do not reset again.`,
      );
      const phrase = confirm;
      setConfirm("");
      setStripeLeft([...r.stripeAccountsLeft, ...r.stripeCustomersLeft]);

      const outcome = await drainStorage(phrase, showProgress, {
        purged: r.purgedStorageObjects,
        remaining: r.remainingStorageObjects,
        done: r.storageDone,
        error: r.storagePurgeError,
      });
      // "Complete" only when every stored file is gone; a stopped purge
      // says what was emptied and leaves the rest to reportPurge's warning.
      const emptied =
        `Emptied ${r.truncatedTables ?? "?"} table(s), ` +
        `removed ${r.deletedAuthUsers ?? "?"} non-admin auth account(s) and ` +
        `purged ${outcome.purged} stored file(s).`;
      setResult(
        outcome.stoppedBecause
          ? `Database emptied. ${emptied} Clearing stored files is not finished.`
          : `Database reset complete. ${emptied}`,
      );
      reportPurge(outcome);
    } catch (err) {
      setProgress(null);
      const msg = err instanceof Error ? err.message : "Reset failed.";
      setError(
        committed
          ? `Clearing stored files failed (${msg}). The database is reset.`
          : msg,
      );
    } finally {
      setBusy(false);
    }
  }

  async function onFinishFiles() {
    if (!armed || busy) return;
    setBusy(true);
    setError(null);
    const phrase = confirm;
    setConfirm("");
    try {
      const outcome = await drainStorage(phrase, showProgress, {
        purged: 0,
        remaining: 0,
        done: false,
        error: null,
      });
      reportPurge(outcome);
      if (!outcome.stoppedBecause) {
        setResult(`Stored files cleared: purged ${outcome.purged} more file(s).`);
      }
    } catch (err) {
      setProgress(null);
      setError(err instanceof Error ? err.message : "Clearing files failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard
      tone="danger"
      icon={<AlertTriangle />}
      title="Reset database"
      subtitle="Irreversible. Wipes operational data — admin configs stay."
    >
      <div className="mt-4 flex flex-col gap-4">
        {/* What goes and what stays, side by side from sm: the operator
            reads both before typing the phrase. */}
        <div className="grid gap-3 sm:grid-cols-2">
          <ScopeList
            label="Deleted"
            items={[
              "Every operational table: places, reservations, consumers, enrichment",
              "Every stored image and menu file",
              "Every auth account that isn't an admin",
            ]}
          />
          <ScopeList
            label="Kept"
            items={[
              "The admin allowlist",
              "Every admin console config",
              "The category, tag and family vocabularies",
            ]}
          />
        </div>
        <p className="text-foreground text-sm leading-relaxed font-medium">
          This cannot be undone.
        </p>

        {/* The phrase and the button share one row from sm; on a phone the
            button takes the full width under the field. */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="flex min-w-0 flex-col gap-1.5 sm:w-64">
            <span className="text-foreground text-sm font-medium">
              Type{" "}
              <span className="text-destructive font-mono font-semibold">
                {CONFIRM_PHRASE}
              </span>{" "}
              to confirm
            </span>
            <TextField
              value={confirm}
              onChange={setConfirm}
              placeholder={CONFIRM_PHRASE}
              autoComplete="off"
              spellCheck={false}
              className="font-mono"
            />
          </label>

          {filesPending ? (
            <Button
              tone="danger"
              size="field"
              pending={busy}
              disabled={!armed}
              onClick={onFinishFiles}
              className="w-full sm:w-auto"
            >
              {busy ? "Clearing files…" : "Finish clearing files"}
            </Button>
          ) : (
            <Button
              tone="danger"
              size="field"
              pending={busy}
              disabled={!armed}
              onClick={() => setAskReset(true)}
              className="w-full sm:w-auto"
            >
              {busy ? "Resetting…" : "Reset database"}
            </Button>
          )}
        </div>

        {/* Outcomes, most urgent first. */}
        {error && <Notice tone="error">{error}</Notice>}
        {warning && <Notice tone="warning">{warning}</Notice>}
        {progress && <Notice tone="info">{progress}</Notice>}
        {result && <Notice tone="success">{result}</Notice>}
        {stripeLeft.length > 0 && (
          <Notice tone="info">
            Left in Stripe (test mode), safe to delete there:{" "}
            <span className="font-mono break-all">{stripeLeft.join(", ")}</span>
          </Notice>
        )}
      </div>
      <ConfirmDialog
        open={askReset}
        danger
        title="Reset database?"
        body="Every operational table is emptied, every stored file is deleted and every non-admin account is removed. This cannot be undone."
        confirmLabel="Reset database"
        onCancel={() => setAskReset(false)}
        onConfirm={() => {
          setAskReset(false);
          return onReset();
        }}
      />
    </SectionCard>
  );
}
