"use client";

import { ScreenHeader } from "@/components/consumer/nav/Screen";
import { createContext, useContext, useId, useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import {
  OVERLAY_BACKDROP_CLASS,
  OVERLAY_EASE,
  useOverlayPresence,
} from "@/components/consumer/overlay/overlay-presence";
import { useOverlayFocus } from "@/components/consumer/overlay/LocalOverlay";
import { isModalContractPath } from "@/lib/routes/map";
import { markPanelExit } from "@/lib/navigate";

// THE detail-modal chrome: a full-height panel that pushes in from the right
// edge, iOS-navigation style, and slides back out on dismiss. Used by every
// route modal in the @modal slot (place / reservation) so opening a
// detail from any surface is one consistent gesture.
//
// Mounting contract: render this from the intercepted segment's layout.tsx,
// NOT its page.tsx. The layout survives the loading.tsx → page.tsx swap, so
// the panel slides in exactly once while the skeleton inside it resolves to
// content. Rendering it from page.tsx replays the slide when data lands.
//
// Positioning contract: `absolute` within the shell's z-[120] modal host —
// never `fixed`, which escapes the MobileFrame card on desktop.
//
// Dismiss is router.back() (after the exit transition) so the URL restores
// to whichever surface the user came from with its state intact.
//
// Focus and name (MESITA-6057): the panel takes focus as LocalOverlay's
// panels do (useOverlayFocus) and gives it back on close, and its dialog is
// named by its own title (SlideOverTitle, which SlideOverHeader draws),
// not "Details" for every panel. "Details" stays only while a skeleton,
// which has no title yet, fills it.

const SlideOverContext = createContext<{
  close: () => void;
  titleId: string;
} | null>(null);

// What had focus before a panel opened, shared by the loading shell and the
// segment's shell that replaces it (useOverlayFocus).
const panelOpener: { current: HTMLElement | null } = { current: null };

// Animated close for anything rendered inside the panel (header back button,
// action bars, body links that should dismiss the modal first).
/** Close the slide-over the same way its own header does (the place
 *  screen's shared top bar uses it, MESITA-2627). */
export function useSlideOverClose() {
  const close = useContext(SlideOverContext)?.close;
  const router = useRouter();
  return close ?? (() => router.back());
}

export function SlideOverShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const onModalRoute = isModalContractPath(pathname);
  const { open, requestClose } = useOverlayPresence(
    () => {
      // The panel already slid out: its Back moves no screen (MESITA-3644).
      markPanelExit();
      router.back();
    },
    { active: onModalRoute },
  );
  const panelRef = useOverlayFocus(open, panelOpener);
  const titleId = useId();
  const context = useMemo(
    () => ({ close: requestClose, titleId }),
    [requestClose, titleId],
  );

  // Stale-slot guard: Next.js keeps an unmatched @modal slot's last active
  // state on soft navigation, so a router.push() fired from inside the modal
  // (a toast's View link, a place link inside a reservation) would leave this
  // panel painted over the new page. If the URL no longer belongs to a modal
  // route, render nothing.
  // Browser-back to the modal URL restores the slot — and this un-hides.
  if (!onModalRoute) return null;

  return (
    <div className="pointer-events-auto absolute inset-0 z-50 overflow-hidden">
      {/* Backdrop is only visible while the panel is mid-slide (the panel is
          full-width), but that beat of dimming is what sells the "on top of
          the screen" layering. */}
      <button
        type="button"
        aria-label="Close"
        tabIndex={-1}
        onClick={requestClose}
        className={cn(
          OVERLAY_BACKDROP_CLASS,
          open ? "opacity-100" : "opacity-0",
        )}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Details"
        aria-labelledby={titleId}
        ref={panelRef}
        tabIndex={-1}
        data-overlay-panel
        className={cn(
          "bg-paper shadow-sheet-left absolute inset-y-0 right-0 flex w-full flex-col overflow-hidden outline-none",
          "transition-transform duration-300 motion-reduce:transition-none",
          OVERLAY_EASE,
          open ? "translate-x-0" : "translate-x-full",
        )}
      >
        <SlideOverContext.Provider value={context}>
          {children}
        </SlideOverContext.Provider>
      </div>
    </div>
  );
}

// Standard slide-over header: dismiss chevron, centered title, optional
// action buttons on the right. Every route modal uses this row so back/close
// affordances sit in the same place on every detail surface.
export function SlideOverHeader({
  title,
  actions,
}: {
  title: string;
  actions?: React.ReactNode;
}) {
  const close = useSlideOverClose();
  // The same header a pushed page wears (MESITA-4097): one header app-wide.
  return (
    <>
      <ScreenHeader title={title} onBack={close} action={actions} />
      <SlideOverTitle>{title}</SlideOverTitle>
    </>
  );
}

/** The panel's accessible name (MESITA-6057): the dialog's aria-labelledby
 *  points here. Hidden, so a screen reader reads the visible title once;
 *  a name reference still reads hidden text. For a panel whose header is
 *  not SlideOverHeader (the place screen's PlaceTopBar). */
export function SlideOverTitle({ children }: { children: string }) {
  const titleId = useContext(SlideOverContext)?.titleId;
  if (!titleId) return null;
  return (
    <span id={titleId} hidden>
      {children}
    </span>
  );
}
