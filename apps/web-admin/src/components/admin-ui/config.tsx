"use client";

import { CheckCircle2 } from "lucide-react";
import { Button as Button } from "./button";
import { cn } from "./cn";

// Config logic — `@/components/admin-ui/config`. The chrome lives in the kit
// (`@/components/admin-ui`); this file keeps only what is config-specific:
// SaveRow.

/** The card's footer: a hairline, Save on the left, Saved beside it. */
export function SaveRow({
  bare = false,
  pending,
  dirty,
  ok,
  onClick,
  loadError,
}: {
  /** One save under several cards (Reservations): no hairline, the page's gap spaces it. */
  bare?: boolean;
  pending: boolean;
  dirty: boolean;
  ok: boolean;
  onClick: () => void;
  /** When set, Save stays disabled — never overwrite a live singleton from a failed load (MESITA-737). */
  loadError?: string | null;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-3", !bare && "border-border mt-5 border-t pt-5")}>
      <Button pending={pending} disabled={!dirty || !!loadError} onClick={onClick}>
        {pending ? "Saving…" : "Save"}
      </Button>
      {ok && !dirty && (
        <span className="text-muted-foreground inline-flex items-center gap-1.5 text-sm">
          <CheckCircle2 aria-hidden className="h-3.5 w-3.5" />
          Saved
        </span>
      )}
    </div>
  );
}
