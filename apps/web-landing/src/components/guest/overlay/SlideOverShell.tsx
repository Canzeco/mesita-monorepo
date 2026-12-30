"use client";

import {
  createContext,
  useCallback,
  useContext,
  useId,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";

import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

import { goBack } from "../place/nav";
import { useOverlayFocus } from "./focus";
import { useOverlayPresence } from "./overlay-presence";

// THE PLACE MODAL (MESITA-6563, MESITA-6864). From md a place opened from a
// card, or a pasted /place/<id>, is a plain white panel (up to 640px wide
// and 880px tall) centred over a light dim (black at 30%), over Discover's
// map, which never moves or blurs. FROM LG IT IS WIDE, up to 1080px
// (Pato, 2026-12-30, MESITA-8176: not a phone's window on a computer): the
// place lays itself in two columns there (the package's place-detail/wide.ts). No slide, scale or fade: it appears and
// closes at once. The dim, Escape or the place's Back closes it, and
// closing goes back in history. The address stays /place/<id>.
//
// BELOW md IT IS NOT A BOX: the shell and its panel are `contents`, so the
// place screen inside is a full screen of its own (place/PlaceLayer). The
// layout is CSS alone, so the server's first paint is right. What CSS cannot
// say (the dialog's role, focus, Escape) waits for the md media query on the
// client.
//
// Mounting contract: render this from the intercepted segment's layout.tsx,
// NOT its page.tsx, so the panel mounts once while the skeleton inside it
// resolves to content. PlacePage (a pasted /place/<id>) wears it too.
//
// POSITION: `fixed` over the whole window, since the document scrolls.

/** md and up: a place opens as the centred modal
 *  (MESITA-6563). "Tablet" is the name it had when it meant md to lg only. */
const TABLET_QUERY = "(min-width: 48rem)";

function subscribeTablet(onChange: () => void) {
  const mq = window.matchMedia(TABLET_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** Is the window a tablet's width? False on the server. */
function useIsTablet(): boolean {
  return useSyncExternalStore(
    subscribeTablet,
    () => window.matchMedia(TABLET_QUERY).matches,
    () => false,
  );
}

const SlideOverContext = createContext<{
  /** The modal's close; null below md (Back is plain there). */
  close: (() => void) | null;
  titleId: string;
} | null>(null);

/** Is this inside a SlideOverShell? PlaceLayer asks, to stop being a full
 *  screen of its own from md. */
export function useInSlideOver(): boolean {
  return useContext(SlideOverContext) !== null;
}

/** Back from a place: the modal's close from md, else `fallback`. */
export function useSlideOverClose(fallback: () => void): () => void {
  const close = useContext(SlideOverContext)?.close;
  return close ?? fallback;
}

export function SlideOverShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const t = useT();
  const pathname = usePathname() ?? "/";
  // Stale-slot guard: Next.js keeps a slot's last page on a soft move (the
  // menu's Discover, say), so a panel left over from /place/<id> hides once
  // the address is no longer a place's.
  const onPlaceRoute = pathname.startsWith("/place/");
  const tablet = useIsTablet();
  const active = onPlaceRoute && tablet;
  const exit = useCallback(() => goBack(router, "/discover"), [router]);
  // Escape still closes it (the presence hook's key listener).
  useOverlayPresence(exit, { active });
  const panelRef = useOverlayFocus(active, { handOn: true });
  const titleId = useId();
  const context = useMemo(
    () => ({ close: tablet ? exit : null, titleId }),
    [tablet, exit, titleId],
  );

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
        aria-modal={active ? true : undefined}
        aria-labelledby={tablet ? titleId : undefined}
        ref={tablet ? panelRef : undefined}
        tabIndex={tablet ? -1 : undefined}
        data-overlay-panel={tablet ? "" : undefined}
        className={cn(
          "md:rounded-ds-md md:bg-ds-paper md:shadow-ds-float contents md:absolute md:top-1/2 md:left-1/2 md:flex md:h-[min(880px,calc(100dvh-3rem))] md:w-[calc(100vw-2rem)] md:max-w-[640px] md:-translate-x-1/2 lg:max-w-[1080px] md:flex-col md:overflow-hidden md:outline-none",
          "md:-translate-y-1/2",
        )}
      >
        <SlideOverContext.Provider value={context}>
          {children}
        </SlideOverContext.Provider>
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
