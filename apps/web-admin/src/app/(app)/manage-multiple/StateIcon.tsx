import {
  AlertTriangle,
  CheckCircle2,
  CircleDot,
  CircleHelp,
  Loader2,
  Sparkles,
  XCircle,
} from "lucide-react";

export type BatchRowState =
  | "pending"
  | "running"
  | "ok"
  | "existed"
  | "enriching"
  | "refused"
  | "error"
  /** The batch threw and the re-check cannot say whether it landed. */
  | "unknown";

/** What each glyph says, for a screen reader and on hover: the colour alone
 *  is never the only signal. */
const STATE_NAME: Record<BatchRowState, string> = {
  pending: "Waiting",
  running: "Running",
  ok: "Done",
  existed: "Already on Mesita",
  enriching: "Rebuilding",
  refused: "Skipped",
  error: "Failed",
  unknown: "Unknown, check before retrying",
};

const GLYPH = "h-4 w-4 shrink-0";

/** Shared glyph for batch rows. Distinguishes created / already existed / enriching / failed,
 *  and refused: a Premier run left the place unchanged on purpose (MESITA-3090). */
export function StateIcon({ state }: { state: BatchRowState }) {
  return (
    <span className="inline-flex shrink-0" title={STATE_NAME[state]}>
      <span className="sr-only">{STATE_NAME[state]}</span>
      <Glyph state={state} />
    </span>
  );
}

function Glyph({ state }: { state: BatchRowState }) {
  if (state === "ok") return <CheckCircle2 aria-hidden className={`text-success ${GLYPH}`} />;
  if (state === "existed")
    return <CircleDot aria-hidden className={`text-muted-foreground ${GLYPH}`} />;
  if (state === "enriching") return <Sparkles aria-hidden className={`text-warning ${GLYPH}`} />;
  if (state === "refused")
    return <AlertTriangle aria-hidden className={`text-warning ${GLYPH}`} />;
  if (state === "unknown")
    return <CircleHelp aria-hidden className={`text-warning ${GLYPH}`} />;
  if (state === "error") return <XCircle aria-hidden className={`text-destructive ${GLYPH}`} />;
  if (state === "running")
    return <Loader2 aria-hidden className={`text-muted-foreground animate-spin ${GLYPH}`} />;
  return <span aria-hidden className={`border-border bg-background rounded-full border ${GLYPH}`} />;
}
