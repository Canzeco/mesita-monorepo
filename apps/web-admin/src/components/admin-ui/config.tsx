"use client";

import { CheckCircle2 } from "lucide-react";
import { Button as Button } from "./button";
import { Chip } from "./chip";
import { cn } from "./cn";

// Config logic — `@/components/admin-ui/config`. The chrome lives in the kit
// (`@/components/admin-ui`); this file keeps only what is config-specific:
// KnobState, SaveRow.

// Per-knob enforcement state (MESITA-738). The console is the operator's model
// of the product, so a control that persists but changes nothing has to SAY so
// next to itself. Three honest states:
//
//   enforced  — a live consumer reads this value; changing it changes behavior
//   fallback  — read only when a higher-precedence source is unset
//   not-wired — persisted, but no consumer reads it yet
//
// Keep the reason one clause and name the reader (or the thing that wins), so
// the claim is checkable against the code rather than taken on faith.
type KnobEnforcement = "enforced" | "fallback" | "not-wired";

const KNOB_STATE: Record<
  KnobEnforcement,
  { label: string; tone: "neutral" | "warning"; dot: boolean }
> = {
  enforced: { label: "Enforced", tone: "neutral", dot: true },
  fallback: { label: "Fallback", tone: "warning", dot: false },
  "not-wired": { label: "Not wired", tone: "neutral", dot: false },
};

export function KnobState({ kind, reason }: { kind: KnobEnforcement; reason: string }) {
  const s = KNOB_STATE[kind];
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Chip tone={s.tone} dot={s.dot}>
        {s.label}
      </Chip>
      <span className="text-muted-foreground type-label font-normal">{reason}</span>
    </span>
  );
}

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
