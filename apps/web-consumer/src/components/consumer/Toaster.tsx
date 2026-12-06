"use client";

import { Z_TOASTER } from "@/lib/z-index";

import { useEffect, useState } from "react";
import { Check, AlertCircle, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { subscribeToToasts, toast, type Toast } from "@/lib/toast";

// Stacked toaster. Mounts inside the consumer shell so toasts float above
// the modal slot + bottom nav. Each toast slides up + fades in via
// tw-animate-css; auto-dismisses after its duration (toast.ts owns the
// timer). Tone drives the icon + accent color.
//
// `absolute` (anchored to the MobileFrame card) — `fixed` floated toasts
// over the whole browser window on desktop, outside the phone card. z-[140]
// keeps them above the @modal host (z-[120]): a "Saved {place}" toast fired
// from inside the place modal must be visible over that modal.
//
// Anchored to the TOP of the card: swipe/save actions fire toasts, and at
// the bottom they collided with the swipe controls + bottom nav. Top-center
// keeps them clear of the gesture surface.

export function Toaster() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  useEffect(() => subscribeToToasts(setToasts), []);

  if (toasts.length === 0) return null;

  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-x-0 top-4 flex flex-col items-center gap-2 px-4",
        Z_TOASTER,
      )}
    >
      {toasts.map((t) => (
        <ToastCard key={t.id} t={t} />
      ))}
    </div>
  );
}

function ToastCard({ t }: { t: Toast }) {
  const Icon =
    t.tone === "success" ? Check : t.tone === "error" ? AlertCircle : null;
  // emerald-600 / red-600 read against the light card; the lighter 400
  // variants we used before were tuned for the old dark surface.
  const iconClass =
    t.tone === "success"
      ? "text-muted-foreground"
      : t.tone === "error"
        ? "text-destructive"
        : "text-foreground";
  return (
    <div
      // An error interrupts (MESITA-6058): said at once, not after what
      // the reader is saying now; the rest wait their turn.
      role={t.tone === "error" ? "alert" : "status"}
      aria-live={t.tone === "error" ? "assertive" : "polite"}
      aria-atomic="true"
      className={cn(
        "animate-in slide-in-from-top-2 fade-in bg-card/95 shadow-elev pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-2xl border px-4 py-2.5 text-sm backdrop-blur duration-200",
        t.tone === "error" ? "border-destructive/40" : "border-border",
      )}
    >
      {Icon && (
        <Icon className={cn("h-4 w-4 shrink-0", iconClass)} strokeWidth={2.5} />
      )}
      <span className="text-foreground flex-1 leading-snug">{t.message}</span>
      {t.action && (
        <button
          type="button"
          onClick={() => {
            t.action?.onClick();
            toast.dismiss(t.id);
          }}
          className="text-secondary hover:bg-muted -mr-2 shrink-0 rounded-full px-3 py-1 text-xs font-semibold"
        >
          {t.action.label}
        </button>
      )}
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => toast.dismiss(t.id)}
        // A 44px target (MESITA-6058) around the small cross; the negative
        // margins keep the toast its old size.
        className="text-muted-foreground hover:bg-muted -my-2.5 -mr-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}
