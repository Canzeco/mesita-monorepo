"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, Copy } from "lucide-react";
import { Button } from "./button";
import { cn } from "./cn";
import { FOCUS_RING_CLASS, TOUCH_TARGET_CLASS } from "./classes";
import { Switch as UiSwitch } from "./ui/switch";

/** An on/off control. `pending` disables it while a write is in flight. */
export function Switch({
  checked,
  onCheckedChange,
  pending = false,
  disabled = false,
  label,
  className,
}: {
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
  pending?: boolean;
  disabled?: boolean;
  /** Accessible name; the switch has no visible text of its own. */
  label: string;
  className?: string;
}) {
  return (
    <UiSwitch
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={pending || disabled}
      aria-label={label}
      className={className}
    />
  );
}

/** One labelled switch in a well: label, optional hint, optional slot. The
 *  design system's SettingsGroup row on white (MESITA-7627): a hairline box
 *  with a 16px corner, a 17px label, a 13px muted line under it. */
export function SwitchRow({
  label,
  hint,
  state,
  checked,
  onCheckedChange,
  pending,
  disabled,
  switchLabel,
  quiet,
}: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  /** The hint stays closed until the label is clicked (MESITA-7370). */
  quiet?: boolean;
  /** A chip beside the label. */
  state?: React.ReactNode;
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
  pending?: boolean;
  disabled?: boolean;
  /** Accessible name when `label` is not plain text. */
  switchLabel?: string;
}) {
  return (
    <div className="border-ds-separator bg-ds-paper flex min-h-11 items-center justify-between gap-ds-lg rounded-ds-lg border px-ds-lg py-ds-md">
      <div className="flex min-w-0 flex-col gap-ds-xs">
        {quiet && hint ? (
          <details className="group">
            <summary
              className={cn(
                "text-ds-body flex w-fit cursor-pointer list-none items-center gap-ds-xs rounded-ds-xs [&::-webkit-details-marker]:hidden",
                FOCUS_RING_CLASS,
              )}
            >
              {label}
              <ChevronRight aria-hidden className="text-ds-faint h-4 w-4 shrink-0 transition-transform group-open:rotate-90" />
            </summary>
            <p className="text-ds-muted text-ds-footnote mt-ds-xs">{hint}</p>
          </details>
        ) : (
          <>
            <span className="text-ds-body">{label}</span>
            {hint ? <span className="text-ds-muted text-ds-footnote">{hint}</span> : null}
          </>
        )}
        {state}
      </div>
      <Switch
        checked={checked}
        onCheckedChange={onCheckedChange}
        pending={pending}
        disabled={disabled}
        label={switchLabel ?? (typeof label === "string" ? label : "")}
      />
    </div>
  );
}

/** Picks one row of a list. The box is 16px; its label is the 44px hit area. */
export function Checkbox({
  checked,
  onCheckedChange,
  disabled = false,
  label,
  className,
}: {
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
  disabled?: boolean;
  /** Accessible name; the box has no visible text of its own. */
  label: string;
  /** Layout only (margin). */
  className?: string;
}) {
  return (
    <label className={cn("inline-flex h-4 w-4 shrink-0 align-middle", TOUCH_TARGET_CLASS, disabled ? "opacity-ds-disabled cursor-not-allowed" : "cursor-pointer", className)}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => onCheckedChange(e.target.checked)}
        className={cn("accent-ds-tint h-4 w-4 cursor-[inherit] rounded-ds-xs", FOCUS_RING_CLASS)}
      />
    </label>
  );
}

/** One stop in a row of mutually exclusive choices; `aria-pressed` marks the
 *  pick. The design system's Chip (MESITA-7627): a 36px capsule, grey at rest,
 *  ink when picked, 15px semibold. */
export function ChoicePill({
  active,
  disabled,
  onClick,
  children,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "text-ds-subhead active:opacity-ds-pressed disabled:opacity-ds-disabled inline-flex h-9 items-center rounded-ds-full px-ds-lg font-semibold tabular-nums transition disabled:cursor-not-allowed",
        active ? "bg-ds-ink text-ds-on-dark" : "bg-ds-fill text-ds-ink",
        FOCUS_RING_CLASS,
        TOUCH_TARGET_CLASS,
      )}
    >
      {children}
    </button>
  );
}

/** A URL hash decoded; a malformed escape ("#%E0%A4%A") stays raw instead of throwing. */
function hashOf(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** The one disclosure: native <details>, ChevronRight turning 90°. No JS state. */
export function Collapsible({
  summary,
  children,
  defaultOpen = false,
  id,
}: {
  summary: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
  /** A link target (MESITA-3939): a URL hash naming it opens it, on first
   *  load and on hashchange, then brings it into view. */
  id?: string;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (!id) return;
    const sync = () => {
      const el = ref.current;
      if (!el || el.open || hashOf(location.hash) !== `#${id}`) return;
      el.open = true;
      requestAnimationFrame(() => el.scrollIntoView({ block: "start" }));
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [id]);
  return (
    <details ref={ref} id={id} className="group mt-ds-xl scroll-mt-16" open={defaultOpen || undefined}>
      <summary
        className={cn(
          "text-ds-muted hover:text-ds-ink text-ds-subhead flex w-fit cursor-pointer list-none items-center gap-ds-xs rounded-ds-full font-semibold [&::-webkit-details-marker]:hidden",
          FOCUS_RING_CLASS,
          TOUCH_TARGET_CLASS,
        )}
      >
        <ChevronRight aria-hidden className="h-4 w-4 transition-transform group-open:rotate-90" />
        {summary}
      </summary>
      <div className="mt-ds-lg">{children}</div>
    </details>
  );
}

/** Copies an id; a ghost sm Button that says Copied, or Couldn't copy, for a moment. */
export function CopyIdButton({ id }: { id: string }) {
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current != null) window.clearTimeout(timer.current);
    },
    [],
  );
  function show(next: "copied" | "failed") {
    setResult(next);
    if (timer.current != null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setResult(null), next === "copied" ? 1200 : 2400);
  }
  return (
    <Button
      tone="ghost"
      size="sm"
      icon={
        result === "copied" ? <Check aria-hidden className="h-4 w-4" /> : <Copy aria-hidden className="h-4 w-4" />
      }
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(id);
          show("copied");
        } catch {
          show("failed");
        }
      }}
    >
      <span aria-live="polite">{result === "copied" ? "Copied" : result === "failed" ? "Couldn't copy" : "Copy"}</span>
    </Button>
  );
}
