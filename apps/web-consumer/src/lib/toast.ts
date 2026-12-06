// Tiny global toast system.
//
// Backed by a module-scope event target so any client component can fire
// `toast("Saved!")` without prop-drilling, useContext, or pulling in
// Sonner / react-hot-toast. The <Toaster /> component subscribes once,
// renders a stack, and auto-dismisses each toast.
//
// Usage:
//   import { toast } from "@/lib/toast";
//   toast("Saved to your places");
//   toast("Couldn't save — try again", { tone: "error" });
//   toast.action("Reserved", { label: "View", onClick: () => setBookingsOpen(true) });

type ToastTone = "info" | "success" | "error";

type ToastInput = {
  message: string;
  tone?: ToastTone;
  durationMs?: number;
  // Optional inline action button — when present the toast holds for 6s by
  // default (3.5s without one), until the user taps it, dismisses it or the
  // hold runs out.
  action?: { label: string; onClick: () => void } | null;
};

export type Toast = {
  id: string;
  /** When it was shown (ms), for the error merge below. */
  at: number;
  message: string;
  tone: ToastTone;
  durationMs: number;
  action: { label: string; onClick: () => void } | null;
};

type Listener = (next: Toast[]) => void;

let toasts: Toast[] = [];
const ERROR_MERGE_MS = 1500;
const listeners = new Set<Listener>();
const dismissTimers = new Map<string, number>();

function emit() {
  // Hand each listener a fresh array reference so React state setters
  // detect the change. Mutating in-place won't trigger a re-render.
  const snap = [...toasts];
  for (const l of listeners) l(snap);
}

function dismiss(id: string) {
  const timer = dismissTimers.get(id);
  if (timer) {
    window.clearTimeout(timer);
    dismissTimers.delete(id);
  }
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

function push(input: ToastInput | string): string {
  const cfg: ToastInput =
    typeof input === "string" ? { message: input } : input;
  // Action toasts hold longer by default because users need a chance to
  // notice + tap the button. 6s feels right — much past that and the user
  // has moved on, much under and they miss it.
  const defaultDuration = cfg.action ? 6000 : 3500;
  const tone = cfg.tone ?? "info";
  const durationMs = cfg.durationMs ?? defaultDuration;

  // A repeated tap on the same disabled affordance (e.g. a locked list row)
  // fires the same message every time — refresh the existing toast's timer
  // instead of stacking duplicates on screen.
  // ONE ERROR, ONE TOAST (MESITA-3021). lib/report-error.ts says a failed
  // call at once; the screen's own catch often says it again in its words a
  // moment later. The later, screen-specific words replace the fresh error,
  // but only when they are an error too: a plain notice keeps its own tone.
  if (tone === "error" && !cfg.action) {
    const fresh = toasts.find(
      (t) => t.tone === "error" && Date.now() - t.at < ERROR_MERGE_MS,
    );
    if (fresh && fresh.message !== cfg.message) {
      toasts = toasts.map((t) =>
        t.id === fresh.id ? { ...t, message: cfg.message } : t,
      );
      emit();
      return fresh.id;
    }
  }
  const dup = toasts.find((t) => t.message === cfg.message && t.tone === tone);
  if (dup) {
    const timer = dismissTimers.get(dup.id);
    if (timer) window.clearTimeout(timer);
    if (durationMs > 0) {
      dismissTimers.set(
        dup.id,
        window.setTimeout(() => dismiss(dup.id), durationMs),
      );
    }
    return dup.id;
  }

  const t: Toast = {
    id: crypto.randomUUID(),
    at: Date.now(),
    message: cfg.message,
    tone,
    durationMs,
    action: cfg.action ?? null,
  };
  toasts = [...toasts, t];
  emit();
  if (t.durationMs > 0) {
    dismissTimers.set(
      t.id,
      window.setTimeout(() => dismiss(t.id), t.durationMs),
    );
  }
  return t.id;
}

// Public API. `toast(...)` is the most common call; the named variants
// keep the call site declarative without losing the option object.
function toastFn(message: string, opts?: Omit<ToastInput, "message">): string {
  return push({ message, ...(opts ?? {}) });
}

const toast = Object.assign(toastFn, {
  success(
    message: string,
    opts?: Omit<ToastInput, "message" | "tone">,
  ): string {
    return push({ message, tone: "success", ...(opts ?? {}) });
  },
  error(message: string, opts?: Omit<ToastInput, "message" | "tone">): string {
    return push({ message, tone: "error", ...(opts ?? {}) });
  },
  // Convenience for the common "did a thing → 'View'" affordance.
  action(
    message: string,
    action: { label: string; onClick: () => void },
    opts?: Omit<ToastInput, "message" | "action">,
  ): string {
    return push({ message, action, ...(opts ?? {}) });
  },
  dismiss,
});

export { toast };

// For the Toaster component only.
export function subscribeToToasts(listener: Listener): () => void {
  listeners.add(listener);
  // Seed the subscriber with the current snapshot so a late mount still
  // sees any in-flight toasts.
  listener([...toasts]);
  return () => {
    listeners.delete(listener);
  };
}
