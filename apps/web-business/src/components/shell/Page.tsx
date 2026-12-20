// A page's header and body column (MESITA-3103).

import { WarningCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { word } from "@/i18n/word";

// One header on every page (Pato, MESITA-3232): a band across the whole page,
// the name and one line. Wine (MESITA-6781); `.business-header` swaps the
// tokens, so an outlined pill in it reads white on wine. The negative margins undo <main>'s padding in
// BusinessShell, and the space below matches its top padding.
export function PageHeader({
  title,
  sub,
  right,
  mark,
  below,
}: {
  /** Under the title, inside the band (MESITA-7546): the page's pills. */
  below?: React.ReactNode;
  /** Before the title (MESITA-7545): an organization's logo or initials. */
  mark?: React.ReactNode;
  title: string;
  sub?: React.ReactNode;
  right?: React.ReactNode;
}) {
  return (
    // Below `lg` (MESITA-6550) the title and its grey line stand alone and the
    // page's buttons wrap in a row under them; from `lg` they sit at the right.
    <header className="business-header bg-wine text-foreground -mx-4 -mt-6 mb-4 flex flex-col gap-4 px-4 pt-6 pb-5 sm:-mx-8 sm:mb-6 sm:px-8 sm:pt-7 sm:pb-6 lg:-mx-12 lg:flex-row lg:flex-wrap lg:items-end lg:justify-between lg:px-12 lg:pt-9 lg:pb-8">
      <div className="flex min-w-0 items-center gap-4 sm:gap-5">
        {mark}
        <div className="min-w-0">
          <h1 className="font-display text-[1.75rem] leading-tight font-semibold tracking-tight break-words sm:text-4xl">{title}</h1>
          {sub ? <p className="text-muted-foreground mt-1.5 text-sm sm:text-[0.9375rem]">{sub}</p> : null}
        </div>
      </div>
      {right}
      {below ? <div className="basis-full">{below}</div> : null}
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
        "border-border bg-card rounded-2xl border p-5 sm:p-6",
        className,
      )}
    >
      {children}
    </section>
  );
}

/** A card's title: the display serif, one size on every page (MESITA-6781). */
export const CARD_TITLE_CLASS = "font-display text-xl font-semibold leading-tight sm:text-[1.375rem]";

/** The quiet outlined pill every page uses for a secondary action (Sign out,
 *  All products, Try again): 44 px tall, with the kit's focus ring. */
export const QUIET_PILL_CLASS = cn(
  "border-border bg-card text-foreground hover:bg-muted/60 inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full border px-5 text-sm font-semibold whitespace-nowrap transition-colors",
  FOCUS_RING_CLASS,
);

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
        "border-destructive/40 bg-destructive/5 flex items-start gap-3 border",
        inline ? "rounded-xl p-4" : "rounded-2xl p-5 sm:p-6",
      )}
    >
      <WarningCircleIcon size={20} weight="fill" className="text-destructive mt-0.5 shrink-0" aria-hidden />
      <div className="min-w-0">
        <p className="text-destructive font-semibold">{title}</p>
        {hint ? <p className="text-muted-foreground mt-1 text-sm text-pretty">{hint}</p> : null}
        {message ? <p className="text-muted-foreground mt-1 text-sm break-words">{message}</p> : null}
        {onRetry ? (
          <button type="button" onClick={onRetry} className={cn(QUIET_PILL_CLASS, "mt-4")}>
            {word("common.label.tryAgain")}
          </button>
        ) : retryHref ? (
          <a href={retryHref} className={cn(QUIET_PILL_CLASS, "mt-4")}>
            {word("common.label.tryAgain")}
          </a>
        ) : null}
      </div>
    </section>
  );
}
