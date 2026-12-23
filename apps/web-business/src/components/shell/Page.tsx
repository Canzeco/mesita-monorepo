// A page's header and body column (MESITA-3103).

import { WarningCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { word } from "@/i18n/word";
import { SubPageBar, type SubPage } from "./SubPageBar";

// One header on every page (Pato, MESITA-3232; one component with its
// sub-pages inside it, MESITA-7676): an ink band across the whole page
// (`.business-header` swaps the tokens, so an outlined pill in it reads white
// on it). Left, the name in the system's large-title (34, 28 on a phone) and
// one line in its subhead (MESITA-7626); right, the page's controls. Under
// them, still inside the band, the page's sub-pages as one bar (SubPageBar),
// and under the bar the one line, which is then the open sub-page's own
// (MESITA-7690): title, bar, line. A page with none has the same header
// without the bar, its line under the title. The negative margins undo
// <main>'s padding in BusinessShell, and the space below matches its top
// padding.
export function PageHeader({
  title,
  sub,
  right,
  mark,
  subPages,
}: {
  /** The page's sub-pages (MESITA-7676): one bar under the title, in the band. */
  subPages?: { label: string; items: readonly SubPage[]; current: string; line?: string } | null;
  /** Before the title (MESITA-7545): a mark, such as a logo. */
  mark?: React.ReactNode;
  title: string;
  sub?: React.ReactNode;
  right?: React.ReactNode;
}) {
  // The open sub-page's line; `subPages.line` when the open page is one the
  // bar does not name (Likes, under Engagement). `sub` is the page's own.
  const line = subPages ? (subPages.line ?? subPages.items.find((p) => p.key === subPages.current)?.line ?? sub) : null;
  return (
    // Below `lg` (MESITA-6550) the title and its grey line stand alone and the
    // page's controls wrap in a row under them; from `lg` they sit at the right.
    <header className="business-header bg-ds-ink text-ds-on-dark -mx-4 -mt-6 mb-ds-lg flex flex-col gap-ds-lg px-4 pt-ds-2xl pb-ds-xl sm:-mx-8 sm:mb-ds-2xl sm:px-8 sm:pb-ds-2xl lg:-mx-12 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between lg:gap-x-ds-2xl lg:gap-y-ds-xl lg:px-12 lg:pt-ds-3xl lg:pb-ds-2xl">
      <div className="flex min-w-0 items-center gap-ds-lg sm:gap-ds-xl">
        {mark}
        <div className="min-w-0">
          <h1 className="text-ds-title-1 font-bold break-words sm:text-ds-large-title">{title}</h1>
          {sub && !subPages ? <p className="text-ds-on-dark-muted mt-ds-xs text-ds-subhead">{sub}</p> : null}
        </div>
      </div>
      {right}
      {subPages ? (
        <div className="min-w-0 basis-full">
          <SubPageBar label={subPages.label} items={subPages.items} current={subPages.current} />
          {/* Always one line, cut short on a narrow screen, so the band is as
              tall on every sub-page. */}
          <p data-sub-page-line="" title={typeof line === "string" ? line : undefined} className="text-ds-on-dark-muted mt-ds-md min-h-[1lh] truncate text-ds-subhead">
            {line}
          </p>
        </div>
      ) : null}
    </header>
  );
}

export function Card({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  // cn, so a card of rows' `p-0 sm:p-0` really is flush (MESITA-3177).
  return (
    <section
      className={cn(
        // The system's card on the grey page: white, 22px, no border (MESITA-7626).
        "bg-ds-paper rounded-ds-xl p-ds-xl sm:p-ds-2xl",
        className,
      )}
    >
      {children}
    </section>
  );
}

/** A card's title: the system's title-3, one size on every page (MESITA-6781, MESITA-7626). */
export const CARD_TITLE_CLASS = "text-ds-title-3 font-semibold";

/** The quiet pill every page uses for a secondary action (Sign out,
 *  All products, Try again): the system's `grey` capsule, 44 px tall, with
 *  the kit's focus ring. */
export const QUIET_PILL_CLASS = cn(
  "bg-ds-fill text-ds-ink hover:bg-ds-fill-strong inline-flex h-11 shrink-0 items-center justify-center gap-ds-sm rounded-ds-full px-ds-xl text-ds-subhead font-semibold whitespace-nowrap transition-colors",
  FOCUS_RING_CLASS,
);

/** The shape of anything in the page header's top right (Pato, 2026-12-23,
 *  MESITA-7763: the buttons were "not visually aligned with the bottom
 *  menu"): the sub-page bar's own grey, and its chip's height and corner. */
export const HEADER_CONTROL_CLASS =
  "bg-white/12 text-ds-on-dark inline-flex h-11 shrink-0 items-center justify-center gap-ds-sm rounded-ds-md px-ds-lg text-ds-subhead font-semibold whitespace-nowrap";

/** A button in the header (Export, Preview). On a phone the header's
 *  controls share one row, edge to edge with the bar under them. */
export const HEADER_BUTTON_CLASS = cn(HEADER_CONTROL_CLASS, "transition-colors hover:bg-white/20 disabled:opacity-50 max-sm:flex-auto", FOCUS_RING_CLASS);

/**
 * A page's read failed (MESITA-5811, the Business sweep): one shape on every
 * page — the destructive card, the page's own sentence in the owner's
 * language, an optional hint, the server's words, and Try again. Try again is
 * a plain link, so it is a full fresh read of the page; `onRetry` makes it a
 * button instead, for a read that must not reload the page under an open
 * modal or a draft (the Preview, the Team box, older payouts; MESITA-5946).
 * `inline` drops the card's outer padding for a failure inside another card
 * (Admin's Verification, Payouts, Team).
 */
export function LoadFailed({
  title,
  hint,
  message,
  retryHref,
  onRetry,
  inline = false,
}: {
  title: string;
  hint?: string;
  message?: string | null;
  retryHref?: string;
  onRetry?: () => void;
  inline?: boolean;
}) {
  return (
    <section
      role="alert"
      className={cn(
        // The system's error tone: status-red with its ink (MESITA-7626).
        "bg-ds-status-red flex items-start gap-ds-md",
        inline ? "rounded-ds-lg p-ds-lg" : "rounded-ds-xl p-ds-xl sm:p-ds-2xl",
      )}
    >
      <WarningCircleIcon size={20} weight="fill" className="text-ds-danger mt-0.5 shrink-0" aria-hidden />
      <div className="min-w-0">
        <p className="text-ds-status-red-ink text-ds-headline font-semibold">{title}</p>
        {hint ? <p className="text-ds-status-red-ink mt-ds-xs text-ds-subhead text-pretty">{hint}</p> : null}
        {message ? <p className="text-ds-status-red-ink mt-ds-xs text-ds-subhead break-words">{message}</p> : null}
        {onRetry ? (
          <button type="button" onClick={onRetry} className={cn(QUIET_PILL_CLASS, "bg-ds-paper mt-ds-lg")}>
            {word("common.label.tryAgain")}
          </button>
        ) : retryHref ? (
          <a href={retryHref} className={cn(QUIET_PILL_CLASS, "bg-ds-paper mt-ds-lg")}>
            {word("common.label.tryAgain")}
          </a>
        ) : null}
      </div>
    </section>
  );
}
