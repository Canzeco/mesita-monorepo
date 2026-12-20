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
