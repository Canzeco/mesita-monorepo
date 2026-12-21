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
      className={`relative inline-flex h-[31px] w-[51px] shrink-0 items-center rounded-ds-full transition disabled:opacity-ds-disabled ${
        // The design system's Switch (MESITA-7626): pink when on, its grey off.
        on ? "bg-ds-tint" : "bg-ds-switch-off"
      }`}
    >
      <span
        className={`bg-ds-paper shadow-ds-segment inline-block size-[27px] rounded-ds-full transition-transform duration-150 ease-out motion-reduce:transition-none ${
          on ? "translate-x-[22px]" : "translate-x-[2px]"
        }`}
      />
    </button>
  );
}

// The design system's Button (MESITA-7626). The primary button is the page's
// main action: the system's `dark` capsule, ink with on-dark words
// (--action-business reads ink since MESITA-7529). Secondary is `grey`, ghost
// the plain word, danger the destructive fill.
const BUTTON_TONE = {
  primary: "bg-ds-ink text-ds-on-dark active:opacity-ds-pressed hover:opacity-90",
  secondary: "bg-ds-fill text-ds-ink hover:bg-ds-fill-strong",
  /** Filled destructive red (a reset, a removal). `size="icon"` is quiet: glyph, red on hover. */
  danger: "bg-ds-danger text-ds-on-dark hover:opacity-90",
  ghost: "text-ds-muted hover:bg-ds-fill hover:text-ds-ink",
} as const;

// A capsule in a row is 30 (`size-button-small`); the console's md is the
// WebNav's 40.
const BUTTON_SIZE = {
  md: "h-10 px-5 text-ds-subhead",
  sm: "h-ds-size-button-small px-4 text-ds-subhead",
  icon: "size-ds-size-button-small p-0",
} as const;

const BUTTON_ICON_DANGER =
  "text-ds-muted hover:bg-ds-status-red hover:text-ds-danger";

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
        "inline-flex shrink-0 items-center justify-center gap-2 rounded-ds-full font-semibold transition disabled:cursor-not-allowed disabled:opacity-ds-disabled " +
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

