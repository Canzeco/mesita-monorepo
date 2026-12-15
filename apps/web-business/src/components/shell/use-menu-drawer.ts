import { useEffect, useRef, useState } from "react";

/** The drawer below lg: whether it is open, and its focus, Escape and
 *  scroll-lock behaviour (moved out of BusinessShell). */
export function useMenuDrawer(pathname: string) {
  // Below lg (MESITA-6327): the menu is open on the page it was opened on, so
  // any navigation (a row, Back) closes it with no effect to run.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const close = () => setOpenOn(null);
  const button = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      // Focus moves in: to the open page's row, else the menu itself.
      (drawer.current?.querySelector<HTMLElement>('[aria-current="page"]') ?? drawer.current)?.focus();
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") setOpenOn(null);
      };
      // From lg the rail is always there: a widened window drops the drawer.
      const wide = window.matchMedia("(min-width: 64rem)");
      const onWide = () => {
        if (wide.matches) setOpenOn(null);
      };
      const root = document.documentElement;
      const overflow = root.style.overflow;
      root.style.overflow = "hidden";
      document.addEventListener("keydown", onKey);
      wide.addEventListener("change", onWide);
      return () => {
        root.style.overflow = overflow;
        document.removeEventListener("keydown", onKey);
        wide.removeEventListener("change", onWide);
      };
    }
    // Focus returns to the button once it closes, never on the first frame.
    if (wasOpen.current) {
      wasOpen.current = false;
      button.current?.focus();
    }
  }, [open]);

  return { open, close, setOpenOn, button, drawer };
}
