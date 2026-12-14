"use client";

import { createContext, useCallback, useContext, useId, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

import { goBack } from "../place/nav";
import { useOverlayFocus } from "./focus";
import { useOverlayPresence } from "./overlay-presence";

// THE PLACE MODAL (MESITA-6563, Round 4; Pato: "the selected place must be a
// modal centered appearing on top of screen, dark in order to not move the
// map"; "Keep it white"). From md a place opened from a card is a white panel
// centred over a dark scrim, over Home's grid or Search's map, which never
// move; the scrim or Escape closes it (Back). It was MESITA-6442's tablet
// slide-over, from the right, md to lg only; the notes below are its history.
//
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

/** md and up: every wide window opens a place as the centred modal
 *  (MESITA-6563). The name stays; it once meant md to lg only. */
const TABLET_QUERY = "(min-width: 48rem)";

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
  // Escape still closes it (the presence hook's key listener).
  useOverlayPresence(exit, { active });
  const panelRef = useOverlayFocus(active, { handOn: true });
  const titleId = useId();
  // A PLAIN MODAL (MESITA-6864, Pato: "just put a simple modal, don't close
  // nor open anything … what is the background dying"): no slide, scale or
  // fade; the page behind stays sharp under a light dim, and a click outside
  // or Back closes it at once.
  const context = useMemo(() => ({ close: tablet ? exit : null, titleId }), [tablet, exit, titleId]);

  return (
    <div
      className={cn(
        "contents md:fixed md:inset-0 md:z-50 md:block md:overflow-hidden",
        !onPlaceRoute && "md:hidden",
      )}
      data-slide-over
    >
      <button
        type="button"
        aria-label={t("guest.slideOver.close")}
        tabIndex={-1}
        onClick={exit}
        className="absolute inset-0 hidden cursor-default bg-black/30 md:block"
      />
      <div
        role={tablet ? "dialog" : undefined}
        aria-modal={tablet ? true : undefined}
        aria-labelledby={tablet ? titleId : undefined}
        ref={tablet ? panelRef : undefined}
        tabIndex={tablet ? -1 : undefined}
        data-overlay-panel={tablet ? "" : undefined}
        className={cn(
          "contents md:absolute md:top-1/2 md:left-1/2 md:flex md:h-[min(880px,calc(100dvh-3rem))] md:w-[calc(100vw-2rem)] md:max-w-[440px] md:-translate-x-1/2 md:flex-col md:overflow-hidden md:rounded-[12px] md:bg-white md:shadow-[0_24px_80px_rgba(0,0,0,0.45)] md:outline-none",
          "md:-translate-y-1/2",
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
