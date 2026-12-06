// A radiogroup drawn as buttons keeps the keyboard's radio rules
// (MESITA-6029): one Tab stop (the checked option, or the first that can be
// picked), and the arrow keys, Home and End move the pick and the focus
// among the options that can be picked, wrapping at the ends.

import type { KeyboardEvent } from "react";

/** The option that holds the group's one Tab stop. */
export function rovingStop<T>(options: readonly T[], checked: T | null | undefined, enabled: (o: T) => boolean = () => true): T | null {
  if (checked !== null && checked !== undefined && options.includes(checked) && enabled(checked)) return checked;
  return options.find(enabled) ?? null;
}

/** Where a key moves the pick, or null when the key is not the group's. */
export function rovingNext<T>(options: readonly T[], from: T | null | undefined, key: string, enabled: (o: T) => boolean = () => true): T | null {
  const open = options.filter(enabled);
  if (open.length === 0) return null;
  if (key === "Home") return open[0];
  if (key === "End") return open[open.length - 1];
  const step = key === "ArrowRight" || key === "ArrowDown" ? 1 : key === "ArrowLeft" || key === "ArrowUp" ? -1 : 0;
  if (step === 0) return null;
  const at = from === null || from === undefined ? -1 : open.indexOf(from);
  if (at === -1) return step === 1 ? open[0] : open[open.length - 1];
  return open[(at + step + open.length) % open.length];
}

/** The group's keydown: picks the next option and focuses its button. The
 *  buttons are the group's `[role=radio]` children, in `options` order. */
export function onRovingKey<T>(
  e: KeyboardEvent<HTMLElement>,
  options: readonly T[],
  checked: T | null | undefined,
  pick: (o: T) => void,
  enabled: (o: T) => boolean = () => true,
): void {
  const from = options.find((o, i) => e.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")[i] === document.activeElement) ?? checked;
  const next = rovingNext(options, from, e.key, enabled);
  if (next === null) return;
  e.preventDefault();
  pick(next);
  e.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")[options.indexOf(next)]?.focus();
}
