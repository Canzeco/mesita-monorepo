import { CheckCircle2 } from "lucide-react";
import { Button } from "./button";
import { Notice } from "./notice";

/** Save is allowed only when something changed, nothing is in flight and every config loaded. */
function canSave({
  dirty,
  pending,
  loadError,
}: {
  dirty: boolean;
  pending: boolean;
  loadError?: string | null;
}): boolean {
  return dirty && !pending && !loadError;
}

/**
 * The strip at the foot of every settings page (PageSave renders it).
 * Sticky, not fixed: a fixed footer is measured against the window, so it ran
 * under the desktop rail. It is the page's last element, so it never covers a
 * card. Four states: blocked, changed, saved, clean.
 */
export function SaveBar({
  loadError,
  dirty,
  due = false,
  ok,
  pending,
  error,
  onDiscard,
  onSave,
}: {
  /** When set, Save stays disabled: never overwrite a config that failed to load (MESITA-737). */
  loadError: string | null;
  dirty: boolean;
  /** Nothing was edited, yet a save has work to do (a price Stripe lacks). */
  due?: boolean;
  ok: boolean;
  pending: boolean;
  error: string | null;
  onDiscard?: () => void;
  onSave: () => void;
}) {
  const allowed = canSave({ dirty: dirty || due, pending, loadError });
  return (
    <div className="border-ds-separator bg-ds-bar pb-safe sticky bottom-0 z-30 -mx-4 mt-auto -mb-10 border-t backdrop-blur sm:-mx-6 sm:-mb-14 sm:pb-0 lg:-mx-8">
      <div className="flex flex-col gap-ds-sm px-4 py-3 sm:flex-row sm:items-center sm:gap-ds-lg sm:px-6 lg:px-8">
        <div className="min-w-0">
          {loadError ? (
            <p className="text-ds-danger text-ds-subhead m-0 font-semibold">
              Save disabled — a config failed to load
            </p>
          ) : dirty ? (
            <p className="text-ds-subhead m-0 font-semibold">
              <span aria-hidden className="bg-ds-ink mr-ds-sm inline-block size-2 rounded-ds-full align-middle" />
              Unsaved changes
            </p>
          ) : ok ? (
            <p className="text-ds-muted text-ds-subhead m-0 inline-flex items-center gap-ds-xs">
              <CheckCircle2 aria-hidden className="h-3.5 w-3.5" />
              Saved
            </p>
          ) : (
            <p className="text-ds-muted text-ds-subhead m-0">{due ? "Something is left to save" : "Nothing to save"}</p>
          )}
        </div>
        <span className="hidden flex-1 sm:block" />
        <div className="flex shrink-0 items-center justify-end gap-ds-sm">
          {onDiscard ? (
            <Button tone="ghost" onClick={onDiscard} disabled={!dirty || pending}>
              Discard
            </Button>
          ) : null}
          <Button
            pending={pending}
            disabled={!allowed}
            onClick={() => {
              if (canSave({ dirty: dirty || due, pending, loadError })) onSave();
            }}
          >
            {pending ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>
      {error ? (
        <div className="px-4 pb-3 sm:px-6 lg:px-8">
          <Notice>
            <span className="flex flex-wrap items-center justify-between gap-ds-md">
              <span className="min-w-0 break-words">{error}</span>
              {/* A stale page (409) says "reload" in its own words. */}
              {/reload/i.test(error) ? (
                <Button size="sm" tone="secondary" onClick={() => window.location.reload()}>
                  Reload
                </Button>
              ) : null}
            </span>
          </Notice>
        </div>
      ) : null}
    </div>
  );
}
