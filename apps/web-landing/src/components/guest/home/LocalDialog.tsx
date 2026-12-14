"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

// THE FLOATING CARD (MESITA-4433, MESITA-4628), cut from the old guest web's
// overlay/LocalOverlay.tsx for Home on mesita.ai (MESITA-6436). The old one
// portalled into the phone-sized MobileFrame card and shared an Escape
// stack and an exit fade with every sheet; the web has no frame and two
// dialogs (Categories, Location), so this is the dialog alone, over the
// whole window: a dimmed backdrop, a rounded card 20px in from every edge,
// Escape and the backdrop close it, focus moves in and comes back, and Tab
// stays inside while it is open. The look is the Design canvas's Modals
// row (MESITA-6946): a white sheet, 24px corners, up to 460px across, over
// a darker blurred backdrop.

const ACTIONABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function LocalDialog({
  open,
  onClose,
  children,
  ariaLabel,
  scroll = false,
  fit = false,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  ariaLabel: string;
  /** A tall dialog: the panel is the overlay's full height and its child
   *  scrolls (the pin step). */
  scroll?: boolean;
  /** Sized by its content up to the overlay's height, then its child
   *  scrolls (Location, Categories). */
  fit?: boolean;
  /** 760px across on a desktop (the Create page's two cards). */
  wide?: boolean;
}) {
  const panel = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const node = panel.current;
    const first = node?.querySelector<HTMLElement>(ACTIONABLE);
    (first && first.tagName !== "INPUT" ? first : node)?.focus({ preventScroll: true });
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeRef.current();
        return;
      }
      if (e.key !== "Tab" || !panel.current) return;
      const stops = Array.from(panel.current.querySelectorAll<HTMLElement>(ACTIONABLE)).filter(
        (el) => el.getClientRects().length > 0,
      );
      const head = stops[0];
      const tail = stops.at(-1);
      if (!head || !tail) {
        e.preventDefault();
        return;
      }
      const active = document.activeElement;
      if (e.shiftKey && (active === head || active === panel.current)) {
        e.preventDefault();
        tail.focus();
      } else if (!e.shiftKey && active === tail) {
        e.preventDefault();
        head.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      className="guest-web fixed inset-0 z-[130] flex items-center justify-center overflow-hidden p-5"
    >
      <button
        type="button"
        aria-label="Close"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-[rgba(23,23,23,0.55)] backdrop-blur-[6px]"
      />
      <div
        ref={panel}
        tabIndex={-1}
        className={cn(
          "relative w-full max-w-[460px] overflow-hidden rounded-[24px] bg-white shadow-[0_24px_64px_rgba(0,0,0,0.35)] outline-none",
          wide && "max-w-[760px]",
          scroll && "flex h-full min-h-0 flex-col",
          fit && "flex max-h-full min-h-0 flex-col",
        )}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
