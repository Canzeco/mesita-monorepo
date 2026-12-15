import { useSyncExternalStore } from "react";

// The app's one passing line (the web's lib/toast.ts): "Reservation
// cancelled.", "Liked". One at a time; a new one replaces the last. The root
// layout draws it (components/toast.tsx).

export type Toast = { id: number; message: string };

/** How long a line stays up. */
const SHOWN_MS = 2600;

let current: Toast | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let next = 1;
const listeners = new Set<() => void>();

function set(value: Toast | null): void {
  current = value;
  listeners.forEach((notify) => notify());
}

/** Say one line over whatever screen is up. Already in the guest's language. */
export function toast(message: string): void {
  if (!message) return;
  clearTimeout(timer);
  set({ id: next++, message });
  timer = setTimeout(() => set(null), SHOWN_MS);
}

function subscribe(notify: () => void): () => void {
  listeners.add(notify);
  return () => void listeners.delete(notify);
}

/** The line that is up now, or null. */
export function useToast(): Toast | null {
  return useSyncExternalStore(subscribe, () => current, () => null);
}
