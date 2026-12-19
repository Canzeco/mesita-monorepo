// The order of a page's one Save (MESITA-7452). Pure, so the rules that keep
// live settings safe are pinned without a DOM (save-run.test.ts).

/** What one part's save answers. */
export type PartSaved = { ok: true } | { ok: false; error: string };

/** A save that got no answer: the write may have landed. */
export const DROPPED = "The connection dropped, so this may have saved or not. Reload to check.";

/** One part of a page's Save: usually one box. */
export type SavePart = {
  /** Unsaved edits. */
  dirty: boolean;
  /** Nothing was edited, yet a save has work to do (a price Stripe lacks). */
  due?: boolean;
  /** Why it cannot be saved as it stands, in words. */
  problem?: string | null;
  /** The live values did not load: never written (MESITA-737). */
  blocked?: boolean;
  /** A stop (no calls, no sales): it saves before the rest and a mistake
   *  elsewhere on the page never holds it back. */
  first?: boolean;
  /** What this change does, when it must be asked about before saving. */
  confirm?: React.ReactNode;
  save: () => Promise<PartSaved>;
  discard: () => void;
};

export type NamedPart = { name: string } & SavePart;

/** The parts a save writes now, in order, and the first reason it stops short. */
export function planSave(parts: readonly NamedPart[]): { run: NamedPart[]; problem: string | null } {
  const changed = parts.filter((p) => !p.blocked && (p.dirty || p.due));
  const stops = changed.filter((p) => p.first && !p.problem);
  const rest = changed.filter((p) => !stops.includes(p));
  const bad = rest.find((p) => p.problem);
  return bad ? { run: stops, problem: `${bad.name}: ${bad.problem}` } : { run: [...stops, ...rest], problem: null };
}

/**
 * Saves every changed part in turn and stops at the first refusal. `read`
 * answers the parts as they are now: one part's save can change what the next
 * one holds. The answer names what was saved and what was not.
 */
export async function runSave(read: () => readonly NamedPart[]): Promise<{ saved: string[]; error: string | null }> {
  const { run, problem } = planSave(read());
  const saved: string[] = [];
  for (const { name } of run) {
    const part = read().find((p) => p.name === name);
    if (!part || part.blocked || !(part.dirty || part.due)) continue;
    const r = await part.save().catch((): PartSaved => ({ ok: false, error: DROPPED }));
    if (!r.ok) return { saved, error: told(saved, `${name}: ${r.error}`) };
    saved.push(name);
  }
  return { saved, error: problem ? told(saved, problem) : null };
}

const told = (saved: readonly string[], why: string) => (saved.length ? `Saved: ${saved.join(", ")}. Not saved: ${why}` : why);
