"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { goBack } from "@/lib/navigate";
import { useKeptScroll } from "@/lib/use-kept-scroll";
import { cn } from "@/lib/utils";
import { HEADER_BAND_HEIGHT } from "./header-size";

// THE FRAME EVERY PUSHED PAGE WEARS (MESITA-3647): back, a centred title, an
// optional action, and the one scroller under them. Every Me page, Settings'
// subpages, Share, the bill, its receipt, a Loyalty Card and a reservation
// opened from a link wear it, so a screen that slides in over another always
// has the same way out in the same place.
//
// ONE BACK MARK: the chevron the place screen's top bar uses. Me pages and
// the bill wore an arrow until this.
//
// FULL PAGE, NOT A SHEET (Pato, 2026-09-12): the screen owns the body, the
// shell owns the bar, and the route map says where the bar shows. It stays
// on every pushed page except the three pay screens (payPlace, payBill,
// payReceipt; MESITA-3739), which own the whole frame like the
// place screen does.
//
// WHITE EVERYWHERE (MESITA-4115, Pato: "remember the white background and
// standardization"): every pushed page, header and footer included, sits on
// white; `paper` now only switches on the overflow watch below.
// PAPER (MESITA-3739, Pato: "white background. that looks like shit"): the
// pay screens sit on white, header included, not on the grey ground. Off a
// production build a paper screen also flags its own overflow
// (`data-overflow` and one console warning), because those screens are
// built to never scroll and the app has no visual QA path. A white page
// that is a list (a Loyalty Card's history, MESITA-3747) says `scrolls` and is
// not watched.
//
// BACK IS A HISTORY POP (lib/navigate.ts goBack): the screen slides away and
// uncovers the one under it, scrolled where you left it; a screen opened
// from outside the app lands on its parent in the route map instead.

export function Screen({
  title,
  children,
  flush = false,
  action,
  onBack,
  noBack = false,
  lead,
  titleMark,
  paper = false,
  scrolls = false,
  bare = false,
  footer,
  header,
}: {
  title: string;
  children: React.ReactNode;
  /** Skip body padding: a feed that lays out its own column. */
  flush?: boolean;
  /** The header's right slot (Profile's Save, MESITA-3101). The side
   *  columns stay equal, so the title stays centred. */
  action?: React.ReactNode;
  /** Replace Back (a screen that must close something first). */
  onBack?: () => void;
  /** No Back button (MESITA-3878: the guest's Pay steps step back with a
   *  named button of their own and leave with their X). */
  noBack?: boolean;
  /** The header's left control in place of Back (MESITA-3880: the Pay
   *  steps' X, beside the title). */
  lead?: React.ReactNode;
  /** A small picture left of the title, centred with it (a Loyalty Card's
   *  place photo, MESITA-4064). */
  titleMark?: React.ReactNode;
  /** Turns on the overflow watch (the pay screens); every screen is white
   *  already. */
  paper?: boolean;
  /** A paper screen that is meant to scroll: no overflow watch. */
  scrolls?: boolean;
  /** No hairline under the header: the page's own top menu closes it
   *  (MESITA-4906). */
  bare?: boolean;
  /** The page's main button, in a white band under a hairline below the
   *  scroller, above the tab bar (MESITA-4052, Pato: "the button module or
   *  section must also have a hr line dividing stuff from white land"). */
  footer?: React.ReactNode;
  /** A band of the page's own in place of the title row (Bookings wears
   *  Home's BrandHeader, MESITA-5195); title is still the page's name. */
  header?: React.ReactNode;
}) {
  const router = useRouter();
  const back = useCallback(() => goBack(router), [router]);
  const keep = useKeptScroll<HTMLDivElement>();
  // A paper screen watches its own fit through the same callback ref.
  const setBody = useCallback(
    (el: HTMLDivElement | null) => {
      keep(el);
      if (!el || !paper || scrolls) return;
      return watchOverflow(el);
    },
    [keep, paper, scrolls],
  );

  return (
    <div className="bg-card flex h-full min-h-0 flex-1 flex-col">
      {header ?? <ScreenHeader
        title={title}
        onBack={onBack ?? back}
        noBack={noBack}
        lead={lead}
        titleMark={titleMark}
        action={action}
        bare={bare}
      />}

      <div
        ref={setBody}
        className={cn(
          "scrollbar-thin-dark min-h-0 flex-1 overflow-y-auto",
          flush ? "flex flex-col" : "px-5 py-5",
        )}
      >
        {children}
      </div>
      {footer ? (
        <div className="border-border bg-card shrink-0 border-t px-5 py-3">
          {footer}
        </div>
      ) : null}
    </div>
  );
}

/** The square every header button wears: Back, and a right-hand action
 *  such as Share (MESITA-4097). */
export const HEADER_BUTTON_CLASS =
  "bg-card text-foreground border-border hover:bg-muted flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition active:scale-[0.98] disabled:opacity-50";

/** THE ONE PAGE HEADER (MESITA-4097, Pato: "use the same header ...
 *  standardize design across app"). Screen draws it, and so does the
 *  slide-over panel a reservation opens in, so a pushed page and a panel
 *  read the same: square Back, the title in the display face, the action
 *  square, a hairline under it. 56px with 40px squares since MESITA-5210
 *  (one header height app-wide, header-size.ts); 60px with 44px before. */
export function ScreenHeader({
  title,
  onBack,
  noBack = false,
  lead,
  titleMark,
  action,
  bare = false,
}: {
  title: string;
  bare?: boolean;
  onBack: () => void;
  noBack?: boolean;
  lead?: React.ReactNode;
  titleMark?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <header className={cn("border-border sticky top-0 z-20 grid shrink-0 grid-cols-[1fr_minmax(0,auto)_1fr] items-center gap-2 px-3 backdrop-blur-xl bg-card", HEADER_BAND_HEIGHT, "box-content", !bare && "border-b")}>
      {lead ? (
        <span className="flex">{lead}</span>
      ) : noBack ? (
        <span className="h-10 w-10" aria-hidden />
      ) : (
        <button type="button" onClick={onBack} aria-label="Back" className={HEADER_BUTTON_CLASS}>
          <ChevronLeft className="h-5 w-5" strokeWidth={2.25} aria-hidden />
        </button>
      )}
      {titleMark ? (
        <h1 className="flex min-w-0 items-center justify-center gap-2 text-xl font-semibold tracking-tight">
          {titleMark}
          <span className="min-w-0 truncate">{title}</span>
        </h1>
      ) : (
        <h1 className="min-w-0 truncate text-center text-xl font-semibold tracking-tight">
          {title}
        </h1>
      )}
      <div className="flex min-h-10 justify-end">{action}</div>
    </header>
  );
}

const SHOW_OVERFLOW = process.env.NEXT_PUBLIC_VERCEL_ENV !== "production";

/** Off production: mark a screen that was built never to scroll when it
 *  does, so a check on a phone or in the browser pane sees it at once.
 *  Returns the ref's cleanup. */
function watchOverflow(el: HTMLDivElement): (() => void) | undefined {
  if (!SHOW_OVERFLOW || typeof ResizeObserver === "undefined") return undefined;
  let warned = false;
  const check = () => {
    const over = el.scrollHeight > el.clientHeight + 1;
    if (over) el.setAttribute("data-overflow", "true");
    else el.removeAttribute("data-overflow");
    if (over && !warned) {
      warned = true;
      console.warn(`[pay fit] ${location.pathname} scrolls: ${el.scrollHeight}px in ${el.clientHeight}px`);
    }
  };
  const ro = new ResizeObserver(check);
  ro.observe(el);
  if (el.firstElementChild) ro.observe(el.firstElementChild);
  check();
  return () => ro.disconnect();
}
