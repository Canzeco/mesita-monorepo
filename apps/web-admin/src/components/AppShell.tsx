"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { MULTIPLE_PLACES_PARENT } from "@/app/(app)/manage-multiple/nav";
import { AdminWordmark, Sidebar, useCreditLinesBadge } from "@/components/Sidebar";
import { Button, DRAWER_SURFACE_CLASS } from "@/components/admin-ui";

type AppShellProps = {
  children: React.ReactNode;
};

// Admin shell wrapper: desktop renders the Sidebar in a static column,
// mobile/tablet (< lg) collapses it into a slide-in drawer triggered from a
// topbar hamburger. Drawer closes on link navigation (onNavigate passed
// to Sidebar), backdrop click, the close button, or Esc. Below lg the closed
// drawer is `inert`, so Tab skips it; the open drawer is a modal dialog and
// the main column behind it is `inert`, so Tab cannot leave it. Opening moves
// focus in, closing returns it to the hamburger. Widening to lg closes it, so
// the drawer (hidden at lg) can never leave the page inert.
export function AppShell({ children }: AppShellProps) {
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const hamburgerRef = useRef<HTMLButtonElement>(null);
  // Both rails below are always mounted, so the badge is read here once per
  // navigation and passed to each, not fetched by each (MESITA-6013).
  const creditBadge = useCreditLinesBadge(usePathname());

  // `lg` is Tailwind's default 64rem.
  useEffect(() => {
    if (!open) return;
    const lg = window.matchMedia("(min-width: 64rem)");
    const onChange = () => {
      if (lg.matches) setOpen(false);
    };
    onChange();
    lg.addEventListener("change", onChange);
    return () => lg.removeEventListener("change", onChange);
  }, [open]);

  // Lock body scroll while drawer is open, and close on Esc.
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    // preventScroll: the frame must never scroll (see below).
    panelRef.current?.querySelector("a")?.focus({ preventScroll: true });
    const hamburger = hamburgerRef.current;
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
      hamburger?.focus({ preventScroll: true });
    };
  }, [open]);

  const close = () => setOpen(false);

  // THE FRAME IS PINNED, NOT MEASURED. `fixed inset-0` resolves against the
  // layout viewport — the same box `html { height: 100% }` uses — and
  // re-resolves on every resize, so the shell can never disagree with the
  // window the way a `100dvh` box can. Nothing is left in body flow, so the
  // document has nothing to scroll: `main` below is the only scroller.
  //
  // `overflow-clip`, never `overflow-hidden`: a hidden box is still a scroll
  // CONTAINER, so a find-in-page hit, an autoFocus, or any scrollIntoView
  // under a subtree that momentarily overflows will scroll the frame — rail
  // and content slide up together, dead space opens below, and with no
  // scrollbar there is no way back short of a reload. Clip creates no scroll
  // container at all, so that cannot happen.
  return (
    <div className="fixed inset-0 flex overflow-clip">
      {/* Desktop sidebar — visible lg+. The column owns the width; the rail fills it. */}
      <div className="hidden w-60 shrink-0 lg:flex">
        <Sidebar creditBadge={creditBadge} />
      </div>

      {/* Mobile / tablet drawer */}
      <div
        className={
          "lg:hidden fixed inset-0 z-50 " +
          (open ? "pointer-events-auto" : "pointer-events-none")
        }
        aria-hidden={!open}
        inert={!open}
      >
        <div
          className={
            "absolute inset-0 bg-foreground/40 backdrop-blur-sm transition-opacity duration-200 " +
            (open ? "opacity-100" : "opacity-0")
          }
          onClick={close}
        />
        <div
          ref={panelRef}
          className={
            // w-60 matches the expanded rail — at w-64 the rail underfilled the
            // panel and the close button floated off its edge.
            `relative h-full w-60 max-w-[85vw] ${DRAWER_SURFACE_CLASS} transition-transform duration-200 ease-out ` +
            (open ? "translate-x-0" : "-translate-x-full")
          }
          role="dialog"
          aria-modal="true"
          aria-label="Admin navigation"
        >
          <Sidebar onNavigate={close} creditBadge={creditBadge} />
          {/* bg-card: the secondary tone has no fill of its own, and on the
              dimmed scrim a bare outline read as nothing. top-6 lines it up
              with the wordmark row. */}
          {open && (
            <Button
              tone="secondary"
              size="icon"
              onClick={close}
              aria-label="Close menu"
              className="bg-card absolute top-6 -right-12"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      <div className="flex min-w-0 min-h-0 flex-1 flex-col" inert={open}>
        {/* Mobile / tablet topbar — hidden lg+ */}
        <header className="border-border bg-card/95 supports-[backdrop-filter]:bg-card/75 sticky top-0 z-30 flex shrink-0 items-center gap-3 border-b px-4 py-2.5 backdrop-blur lg:hidden">
          <Button
            ref={hamburgerRef}
            tone="secondary"
            size="icon"
            onClick={() => setOpen(true)}
            aria-label="Open menu"
            aria-expanded={open}
            className="shrink-0"
          >
            <Menu className="h-4 w-4" />
          </Button>
          <Link href={MULTIPLE_PLACES_PARENT.href} title="Mesita Admin" className="min-w-0 truncate">
            <AdminWordmark />
          </Link>
        </header>

        <main className="flex-1 overflow-x-hidden overflow-y-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
