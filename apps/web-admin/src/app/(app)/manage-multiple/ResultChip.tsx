import { Chip, type ChipTone } from "@/components/admin-ui";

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

/** How a place's run ended, in one word (Pato, 2026-12-18, MESITA-7430). A
 *  rebuild has only started and an unknown one may have run: neither is ever
 *  called a success. */
const RESULT: Record<BatchRowState, readonly [string, ChipTone]> = {
  pending: ["Waiting", "neutral"],
  running: ["Running", "neutral"],
  ok: ["Success", "success"],
  existed: ["Skipped", "neutral"],
  enriching: ["Started", "warning"],
  refused: ["Skipped", "neutral"],
  error: ["Failed", "danger"],
  unknown: ["Unknown", "warning"],
};

export function ResultChip({ state }: { state: BatchRowState }) {
  const [word, tone] = RESULT[state];
  return <Chip tone={tone}>{word}</Chip>;
}
