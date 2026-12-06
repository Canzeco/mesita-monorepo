"use client";

import { useState, type KeyboardEvent, type MouseEvent } from "react";
import { Check } from "lucide-react";
import { Popover } from "radix-ui";
import { cn } from "@/lib/utils";
import { Z_LOCAL_OVERLAY } from "@/lib/z-index";

// TWO STATES, NOTHING IN BETWEEN (MESITA-5296). Verified = a DM proved the
// account (`instagram_proved_at`).
// A CIRCLE THE INSTAGRAM BADGE'S SIZE (MESITA-5306): 20px beside a handle,
// as InstagramBadge's h-5; 14px on a small line. Black is Mesita's own mark,
// never Instagram's blue check.
// BLACK ✓ OR GREY ? (Pato, 2026-12-01, MESITA-5341: "use different sign for
// X when not verified … unverified gray?"; before, MESITA-5330's black ✕):
// a grey "?" reads "not checked", never "wrong" or an alarm.
// TAPPING IT EXPLAINS IT ("if someone clicks the badge, either verified or
// not, mention this account has not been verified"): a small popover with
// one plain sentence.
// Social's feed rows show no mark at all (MESITA-5330: "don't show the
// warning sign in the preview mini"); it lives where the handle is the
// subject: the person card, Me › Instagram.

export const INSTAGRAM_MARK_COPY = {
  verified: "This Instagram account is verified on Mesita: its owner proved it by message.",
  notVerified: "This Instagram account hasn't been verified.",
} as const;

export function InstagramStatusMark({
  verified,
  size = "sm",
  className,
}: {
  verified: boolean;
  /** sm: a small line's 14px circle; md: a pill's 20px circle (the badge's). */
  size?: "sm" | "md";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const box = size === "md" ? "h-5 w-5" : "h-3.5 w-3.5";
  const glyph = size === "md" ? "h-3 w-3" : "h-2.5 w-2.5";
  const label = verified ? "Verified on Mesita" : "Not verified on Mesita";

  // The mark sits beside a link, never inside one (MESITA-6052): the handle
  // pill's link covers the pill, so the tap stays the mark's own and never
  // reaches the pill.
  const toggle = (e: MouseEvent | KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setOpen((o) => !o);
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Anchor asChild>
        <span
          role="button"
          tabIndex={0}
          aria-label={label}
          aria-expanded={open}
          title={label}
          data-instagram-mark={verified ? "verified" : "not-verified"}
          onClick={toggle}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") toggle(e);
          }}
          className={cn(
            // after: a bigger finger target than the small circle.
            "relative inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full text-white after:absolute after:-inset-2 after:content-['']",
            verified ? "bg-black" : "bg-neutral-400",
            box,
            className,
          )}
        >
          {verified ? (
            <Check className={glyph} strokeWidth={3.5} aria-hidden />
          ) : (
            // The question mark out of lucide's CircleHelp, drawn at the ✓'s
            // stroke so both glyphs weigh the same.
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={3.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              className={glyph}
              aria-hidden
            >
              <path d="M8.5 8.5a3.5 3.5 0 0 1 6.8 1.2c0 2.3-3.3 3.3-3.3 4.8" />
              <path d="M12 19.5h.01" />
            </svg>
          )}
        </span>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="center"
          sideOffset={8}
          collisionPadding={12}
          // React events bubble out of a portal to the link that holds the
          // mark; a tap on the note must not open Instagram.
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          className={cn(
            "border-border bg-card text-foreground max-w-64 rounded-xl border px-3 py-2 text-sm leading-snug font-normal shadow-lg",
            // Over a route modal or local sheet (the card it explains).
            Z_LOCAL_OVERLAY,
          )}
          data-instagram-mark-note
        >
          {verified ? INSTAGRAM_MARK_COPY.verified : INSTAGRAM_MARK_COPY.notVerified}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
