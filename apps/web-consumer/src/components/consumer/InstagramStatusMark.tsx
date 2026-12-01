"use client";

import { useState, type KeyboardEvent, type MouseEvent } from "react";
import { Check, X } from "lucide-react";
import { Popover } from "radix-ui";
import { cn } from "@/lib/utils";
import { Z_LOCAL_OVERLAY } from "@/lib/z-index";

// TWO STATES, NOTHING IN BETWEEN (MESITA-5296). Verified = a DM proved the
// account (`instagram_proved_at`).
// A CIRCLE THE INSTAGRAM BADGE'S SIZE (MESITA-5306): 20px beside a handle,
// as InstagramBadge's h-5; 14px on a small line. Black is Mesita's own mark,
// never Instagram's blue check.
// ALWAYS BLACK, ✓ OR ✕ (Pato, 2026-11-30, MESITA-5330: "show it black as the
// verified sign … instead of a warning write an X, X means not verified …
// warning seems like cyberattack"). Same circle, same black; only the glyph
// differs. TAPPING IT EXPLAINS IT ("if someone clicks the badge, either
// verified or not, mention this account has not been verified"): a small
// popover with one plain sentence.
// Social's feed rows show no mark at all (MESITA-5330: "don't show the
// warning sign in the preview mini"); it lives where the handle is the
// subject: the person card, Me › Instagram.

export const INSTAGRAM_MARK_COPY = {
  verified: "This Instagram account is verified on Mesita: its owner proved it by message.",
  notVerified: "This Instagram account hasn't been verified. Anyone can type a handle.",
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

  // The mark often sits inside a link (the handle pill opens Instagram): the
  // tap is the mark's own, so the link neither navigates nor hears it.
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
            "relative inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full bg-black text-white after:absolute after:-inset-2 after:content-['']",
            box,
            className,
          )}
        >
          {verified ? (
            <Check className={glyph} strokeWidth={3.5} aria-hidden />
          ) : (
            <X className={glyph} strokeWidth={3.5} aria-hidden />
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
