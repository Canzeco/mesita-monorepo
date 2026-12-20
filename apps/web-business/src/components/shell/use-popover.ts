import { useEffect, useRef, useState } from "react";

/** A small menu that opens over the side menu (MESITA-7465: the place list,
 *  More). Open on the page it was opened on, so any navigation closes it; a
 *  press outside it or Escape closes it too, before the drawer hears the key. */
export function usePopover(pathname: string) {
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpenOn(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpenOn(null);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return { open, box, toggle: () => setOpenOn(open ? null : pathname), close: () => setOpenOn(null) };
}

/** The floating box over the menu: white, a hairline and a shadow (MESITA-7497). */
export const POPOVER = "bg-(--rail-card) border-border absolute inset-x-0 z-10 flex flex-col rounded-2xl border p-2 shadow-xl";
/** A row inside it. */
export const POPOVER_ROW = "text-foreground hover:bg-(--rail-pill) flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left text-[0.9375rem] transition-colors";
