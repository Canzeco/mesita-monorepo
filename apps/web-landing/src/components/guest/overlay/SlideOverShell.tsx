"use client";

import { createContext, useCallback, useContext, useId, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

import { goBack } from "../place/nav";
import { useOverlayFocus } from "./focus";
import { OVERLAY_BACKDROP_CLASS, OVERLAY_EASE, useOverlayPresence } from "./overlay-presence";

// THE TABLET'S SLIDE-OVER (MESITA-6442), imported from the old guest web's
// overlay/SlideOverShell.tsx (f89818baa^). From md to lg (768 to 1023 px) a
// place opened from a card slides in from the right over the feed, the icon
// rail still beside it; the dimmed feed under it closes it. The address is
// still /place/<id> (MESITA-6437), and closing runs Back.
//
// ONLY THE TABLET SEES IT. Every class here wears `md:max-lg:`; below md and
// from lg the shell and its panel are `contents`, so the place screen inside
// lays out as it did before: a full screen on a phone, the right column on a
// desktop. The layout is CSS alone, so the server's first paint is right.
// What CSS cannot say (the dialog's role, focus, Escape, the close
// animation) waits for the tablet media query on the client.
//
// Mounting contract: render this from the intercepted segment's layout.tsx,
// NOT its page.tsx, so the panel slides in once while the skeleton inside it
// resolves to content. PlacePage (a pasted /place/<id>) wears it too, over
// Home's feed.
//
// POSITION. The old rule was `absolute` inside the MobileFrame card, never
// `fixed`. The guest web has no card: the document scrolls, so a panel
// `absolute` in the feed column would sit at the column's top, off screen
// once the feed has scrolled. It is `fixed`, and starts under the 64px top
// menu (shell/TopNav.tsx, MESITA-6480) so the menu stays usable.

/** The tablet's width, as Tailwind's md and lg say it. */
const TABLET_QUERY = "(min-width: 48rem) and (max-width: 63.99rem)";

function subscribeTablet(onChange: () => void) {
  const mq = window.matchMedia(TABLET_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** Is the window a tablet's width? False on the server. */
export function useIsTablet(): boolean {
  return useSyncExternalStore(
    subscribeTablet,
    () => window.matchMedia(TABLET_QUERY).matches,
    () => false,
  );
}

const SlideOverContext = createContext<{
  /** The animated close; null off the tablet (Back is plain there). */
  close: (() => void) | null;
  titleId: string;
} | null>(null);

/** Is this inside a SlideOverShell? PlaceLayer asks, to stop being a full
 *  screen of its own on a tablet. */
export function useInSlideOver(): boolean {
  return useContext(SlideOverContext) !== null;
}

/** Back from a place: the slide-over's animated close on a tablet, else
 *  `fallback`. */
export function useSlideOverClose(fallback: () => void): () => void {
  const close = useContext(SlideOverContext)?.close;
  return close ?? fallback;
}

export function SlideOverShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const t = useT();
  const pathname = usePathname() ?? "/";
  // Stale-slot guard: Next.js keeps a slot's last page on a soft move (the
  // rail's Search, say), so a panel left over from /place/<id> hides once
  // the address is no longer a place's.
  const onPlaceRoute = pathname.startsWith("/place/");
  const tablet = useIsTablet();
  const active = onPlaceRoute && tablet;
  const exit = useCallback(() => goBack(router, "/"), [router]);
  const { open, requestClose } = useOverlayPresence(exit, { active });
  const panelRef = useOverlayFocus(open && tablet, { handOn: true });
  const titleId = useId();
  const context = useMemo(() => ({ close: tablet ? requestClose : null, titleId }), [tablet, requestClose, titleId]);

  return (
    <div
      className={cn(
        "contents md:max-lg:fixed md:max-lg:top-16 md:max-lg:bottom-0 md:max-lg:inset-x-0 md:max-lg:z-50 md:max-lg:block md:max-lg:overflow-hidden",
        !onPlaceRoute && "md:max-lg:hidden",
      )}
      data-slide-over
    >
      <button
        type="button"
        aria-label={t("guest.slideOver.close")}
        tabIndex={-1}
        onClick={requestClose}
        className={cn(OVERLAY_BACKDROP_CLASS, "hidden md:max-lg:block", open ? "opacity-100" : "opacity-0")}
      />
      <div
        role={tablet ? "dialog" : undefined}
        aria-modal={tablet ? true : undefined}
        aria-labelledby={tablet ? titleId : undefined}
        ref={tablet ? panelRef : undefined}
        tabIndex={tablet ? -1 : undefined}
        data-overlay-panel={tablet ? "" : undefined}
        className={cn(
          "contents md:max-lg:absolute md:max-lg:inset-y-0 md:max-lg:right-0 md:max-lg:flex md:max-lg:w-full md:max-lg:max-w-[420px] md:max-lg:flex-col md:max-lg:overflow-hidden md:max-lg:shadow-2xl md:max-lg:outline-none",
          "md:max-lg:transition-transform md:max-lg:duration-300 motion-reduce:transition-none",
          OVERLAY_EASE,
          open ? "md:max-lg:translate-x-0" : "md:max-lg:translate-x-full",
        )}
      >
        <SlideOverContext.Provider value={context}>{children}</SlideOverContext.Provider>
      </div>
    </div>
  );
}

/** The panel's accessible name: the dialog's aria-labelledby points here.
 *  Hidden; the place screen's own top bar shows the name. */
export function SlideOverTitle({ children }: { children: string }) {
  const titleId = useContext(SlideOverContext)?.titleId;
  if (!titleId) return null;
  return (
    <span id={titleId} hidden>
      {children}
    </span>
  );
}
