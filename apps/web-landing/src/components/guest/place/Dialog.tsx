"use client";

import { useEffect, type ReactNode } from "react";
import { useT } from "@/i18n/useT";

// A SMALL MODAL CARD for the place screens (MESITA-6437): the dots menu and
// the Maps ask. A backdrop, Escape and a tap outside close it. Not a sheet,
// and no animation. The Design canvas's sheet (MESITA-6948): white, 24px
// corners, over a darker blurred backdrop.
export function PlaceDialog({
  open,
  onClose,
  ariaLabel,
  children,
}: {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  children: ReactNode;
}) {
  const t = useT();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label={t("common.label.close")}
        tabIndex={-1}
        className="absolute inset-0 bg-[rgba(23,23,23,0.55)] backdrop-blur-[6px]"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        className="relative w-full max-w-[400px] overflow-hidden rounded-[24px] bg-white text-[#171717] shadow-[0_24px_64px_rgba(0,0,0,0.35)]"
      >
        {children}
      </div>
    </div>
  );
}

/** One short line that says what just happened ("Link copied"), at the
 *  bottom of the screen; the host clears it. */
export function PlaceFlash({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-[80] flex justify-center px-4" role="status">
      <span className="bg-foreground text-background rounded-full px-4 py-2 text-sm font-semibold shadow-lg">
        {text}
      </span>
    </div>
  );
}
