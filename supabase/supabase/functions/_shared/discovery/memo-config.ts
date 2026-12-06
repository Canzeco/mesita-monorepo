// Memo knobs: app_config.memo_config (MESITA-1248).
//
// Folds the six leftover memo_* scalar columns into one jsonb. Greeting has no
// editor (admin-web-{get,update}-memo-config were deleted as dead code): it is
// read as saved, blank by default. The persona is discovery_config.chat.prompt;
// the brain's model is models_config.memo.model.
import { asRecord } from "../core/config-coerce.ts";

export type MemoConfig = {
  greeting: string;
};

export const DEFAULT_MEMO_CONFIG: MemoConfig = {
  greeting: "",
};

function text(v: unknown, fallback: string): string {
  return typeof v === "string" ? v : fallback;
}

export function normalizeMemoConfig(raw: unknown): MemoConfig {
  const r = asRecord(raw);
  const d = DEFAULT_MEMO_CONFIG;
  return {
    greeting: text(r.greeting, d.greeting),
  };
}
