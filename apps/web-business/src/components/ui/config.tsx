"use client";

import { Loader2 } from "lucide-react";

// Shared admin config kit — `@/components/ui/config`.
// Light-themed; semantic tokens only. Canonical for new config pages
// (see docs/design/console-kits.md). Config pages
// import from here.

export function Switch({
  on,
  pending,
  onClick,
  label,
}: {
  on: boolean;
  pending: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={pending}
      aria-pressed={on}
      aria-label={label}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition disabled:opacity-50 ${
        // ON wears the brand's near-black, Mesita Business's action colour.
        on ? "bg-action-business" : "bg-foreground/25"
      }`}
    >
      <span
        className={`bg-action-business-foreground inline-block h-5 w-5 rounded-full shadow transition-transform ${
          on ? "translate-x-6" : "translate-x-1"
        }`}
      />
    </button>
  );
}

// The primary button is the page's main action: the brand's near-black with
// its page-ground words (--action-business, docs/brand/colour.md Action colours; MESITA-5673).
const BUTTON_TONE = {
  primary: "bg-action-business text-action-business-foreground hover:opacity-90",
  secondary:
    "border-border text-muted-foreground hover:bg-muted hover:text-foreground border",
  /** Filled destructive red (a reset, a removal). `size="icon"` is quiet: glyph, red on hover. */
  danger: "bg-destructive text-destructive-foreground hover:opacity-90",
  ghost: "text-muted-foreground hover:bg-muted hover:text-foreground",
} as const;

const BUTTON_SIZE = {
  md: "h-10 px-5 text-sm",
  sm: "h-8 px-3 text-xs",
  icon: "h-8 w-8 p-0",
} as const;

const BUTTON_ICON_DANGER =
  "text-muted-foreground hover:bg-destructive/10 hover:text-destructive";

/** Config-skin button. `danger` is the destructive fill, never the Reserve red. */
export function Button({
  tone = "primary",
  size = "md",
  pending = false,
  disabled,
  type = "button",
  onClick,
  icon,
  title,
  "aria-label": ariaLabel,
  children,
}: {
  tone?: keyof typeof BUTTON_TONE;
  size?: keyof typeof BUTTON_SIZE;
  pending?: boolean;
  disabled?: boolean;
  type?: "button" | "submit";
  onClick?: () => void;
  /** Leading glyph on labelled buttons; omitted while `pending`. */
  icon?: React.ReactNode;
  title?: string;
  "aria-label"?: string;
  children: React.ReactNode;
}) {
  const toneClass =
    size === "icon" && tone === "danger" ? BUTTON_ICON_DANGER : BUTTON_TONE[tone];
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || pending}
      title={title}
      aria-label={ariaLabel}
      className={
        "inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 " +
        toneClass +
        " " +
        BUTTON_SIZE[size]
      }
    >
      {pending ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : size === "icon" ? (
        children
      ) : (
        icon
      )}
      {size === "icon" ? null : children}
    </button>
  );
}

