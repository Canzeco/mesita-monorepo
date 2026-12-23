"use client";

import { CheckCircle2, Loader2 } from "lucide-react";
import { ErrorNote } from "@/components/ErrorNote";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { usePlaceContext } from "./PlaceContext";
import { useT } from "@/i18n/useT";

/** The profile's save bar: the profile's own draft, through PlaceContext. */
export function PlaceSaveBar() {
  const { isDirty, dirtyLabels, savePending, saveError, saveOk, saveAll, requestDiscard } = usePlaceContext();
  return <SaveBar isDirty={isDirty} dirtyLabels={dirtyLabels} savePending={savePending} saveError={saveError} saveOk={saveOk} onSave={saveAll} onDiscard={requestDiscard} />;
}

/**
 * The page's ONE save.
 *
 * No card has its own SaveBar: per-card footers would ask the same question
 * many times, each answerable only by finding the amber dot inside the card
 * you happened to edit. Here the answer is one line, in one place, and it names
 * WHICH boxes are unsaved rather than just asserting that something is.
 *
 * It floats rather than sitting at the bottom of the document because the
 * Profile tab is a masonry column taller than the viewport: a save pinned to
 * the end of the content is a save you have to go looking for. Sticky-bottom
 * keeps it reachable from wherever you are in the form, and it only exists
 * while there is something to save — a permanent bar on a clean page is chrome
 * that never earns its pixels.
 *
 * Profile wears it through PlaceSaveBar; Rewards, with its own draft, passes
 * its own state (MESITA-7708).
 */
export function SaveBar({
  isDirty,
  dirtyLabels,
  savePending,
  saveError,
  saveOk,
  onSave,
  onDiscard,
}: {
  isDirty: boolean;
  dirtyLabels: string[];
  savePending: boolean;
  saveError: string | null;
  saveOk: boolean;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const t = useT();

  // Nothing to say: no unsaved work, no save in flight, and no failure still
  // waiting to be read.
  if (!isDirty && !savePending && !saveError && !saveOk) return null;

  const count = dirtyLabels.length;

  return (
    <div
      className="pointer-events-none sticky inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-4 sm:pb-6"
      // The bar sits above the home indicator on a phone; without this it
      // overlaps the gesture area and the last card underneath it.
      style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
    >
      <div className="border-border bg-card shadow-elev pointer-events-auto flex w-full max-w-2xl flex-col gap-2 rounded-2xl border p-3 sm:flex-row sm:items-center sm:gap-4 sm:rounded-full sm:py-3 sm:pr-3 sm:pl-5">
        <div className="flex min-w-0 flex-1 items-center gap-3" aria-live="polite">
          {savePending ? (
            <>
              <Loader2 className="text-muted-foreground h-4 w-4 shrink-0 animate-spin" />
              <span className="text-ds-subhead font-semibold">{t("profile.label.saving")}</span>
            </>
          ) : saveOk && !isDirty ? (
            <>
              <CheckCircle2 className="text-status-green-foreground h-4 w-4 shrink-0" aria-hidden />
              <span className="text-ds-subhead font-semibold">{t("profile.label.saved")}</span>
            </>
          ) : (
            <>
              {/* Unsaved work is pending: the status amber. */}
              <span
                className="bg-status-amber-foreground h-2 w-2 shrink-0 animate-pulse rounded-full motion-reduce:animate-none"
                aria-hidden
              />
              {/* Count and names on one line that ends in an ellipsis: a
                  long list never pushes the buttons off a phone. The full
                  list is the title. */}
              <span className="flex min-w-0 items-baseline gap-2" title={dirtyLabels.join(", ")}>
                <span className="shrink-0 text-ds-subhead font-semibold tabular-nums">
                  {count}{" "}{t("profile.label.unsaved")}
                </span>
                {count > 0 ? (
                  <span className="text-muted-foreground min-w-0 truncate text-ds-caption-1">
                    {dirtyLabels.join(", ")}
                  </span>
                ) : null}
              </span>
            </>
          )}
        </div>

        {/* A phone: Discard and Save share the row, Save the wider. */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onDiscard}
            disabled={savePending || !isDirty}
            className={`border-border text-foreground/70 hover:bg-muted hover:text-foreground inline-flex h-11 flex-1 items-center justify-center rounded-full border px-4 text-ds-subhead font-semibold transition active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40 sm:flex-none ${FOCUS_RING_CLASS}`}
          >
            {t("profile.label.discard")}
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={savePending || !isDirty}
            className={`bg-action-business text-action-business-foreground inline-flex h-11 flex-[2] items-center justify-center gap-2 rounded-full px-5 text-ds-subhead font-semibold transition hover:opacity-90 active:scale-[0.98] disabled:opacity-60 sm:flex-none ${FOCUS_RING_CLASS}`}
          >
            {savePending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            {t("profile.label.saveChanges")}
          </button>
        </div>
      </div>

      {saveError ? (
        <div className="pointer-events-auto absolute inset-x-4 bottom-full mb-2 flex justify-center">
          {/* One box: ErrorNote's own (the shell's LoadFailed, which is the
              alert), on an opaque card so the form underneath never reads
              through it. */}
          <div className="bg-card shadow-card w-full max-w-2xl rounded-xl [&>div]:mt-0">
            <ErrorNote message={saveError} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
