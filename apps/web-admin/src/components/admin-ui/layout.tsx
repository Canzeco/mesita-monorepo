import Link from "next/link";
import { JUMP_BAR_CLASS } from "./classes";
import { cn } from "./cn";
import { FaqCard, type Faq } from "./faq";
import { PageSave } from "./page-save";

// Page chrome (MESITA-3261, MESITA-3948). Server-safe: no hooks, no handlers; the Save is a client file.
// The band's negative margins undo exactly the padding the column sets.

/** The white band across the whole pane. Exported for the loading screen. */
export const PAGE_BAND_CLASS =
  "border-border bg-card -mx-4 -mt-6 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-5 sm:-mx-6 sm:-mt-8 sm:px-6 lg:-mx-8 lg:px-8";

/** The one column of cards and its one gap. Exported for the loading screen. */
export const PAGE_BODY_CLASS = "flex min-w-0 flex-col gap-6";

/** Every authenticated admin surface. Full width of the pane, and at least its
 *  height, so a centred state fills a short page. */
export function PageContainer({
  children,
  className,
}: {
  children: React.ReactNode;
  /** Layout only (gap, grid); never colour, radius or padding. */
  className?: string;
}) {
  return (
    <div className={cn("flex min-h-full w-full flex-col px-4 pt-6 pb-10 sm:px-6 sm:pt-8 sm:pb-14 lg:px-8", className)}>
      {children}
    </div>
  );
}

/** The page title band. Page-level actions go in `right`, which wraps under the title below sm. */
export function PageHeader({
  title,
  description,
  right,
}: {
  title: string;
  description?: string;
  right?: React.ReactNode;
}) {
  return (
    <header className={PAGE_BAND_CLASS}>
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-semibold">{title}</h1>
        {description ? <p className="text-muted-foreground mt-0.5 text-sm">{description}</p> : null}
      </div>
      {right}
    </header>
  );
}

/** A page's tabs, each its own address: the sub-menu row of `ConfigPageLayout`. */
export function PageTabs({
  label,
  tabs,
  current,
}: {
  /** Names the row for a screen reader. */
  label: string;
  tabs: readonly { href: string; label: string }[];
  /** The `href` of the tab on screen. */
  current: string;
}) {
  return (
    <nav aria-label={label} className={`${JUMP_BAR_CLASS} z-20 flex flex-wrap gap-2`}>
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.href === current ? "page" : undefined}
          className={cn(
            "inline-flex min-h-9 items-center rounded-full px-3.5 text-sm font-semibold transition",
            tab.href === current ? "bg-foreground text-background" : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground border",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

/**
 * The one page (MESITA-7352). Every admin page is this and nothing else: the
 * band (title, one line, at most one thing on the right), an optional sub-menu
 * row directly under it, one full-width column of cards at one gap, the
 * last of them the page's FAQs.
 * A page never sets its own container, band, FAQs card, width limit or card gap.
 */
export function ConfigPageLayout({
  title,
  description,
  right,
  subnav,
  faqs,
  save = false,
  children,
}: {
  title: string;
  description?: string;
  /** At most one thing: a count, a state chip or the page's one action. */
  right?: React.ReactNode;
  /** The page's sections or tabs, as one row of pills (a `JUMP_BAR_CLASS` nav). */
  subnav?: React.ReactNode;
  /** The last card's questions. Required: every page explains itself (MESITA-7374). */
  faqs: readonly Faq[];
  /** The page edits settings: its one Save sits at the foot, under every box (MESITA-7452). */
  save?: boolean;
  children: React.ReactNode;
}) {
  // The bar carries its own mb-4, so the cards start 24px under either.
  const body = cn(PAGE_BODY_CLASS, subnav ? "mt-2" : "mt-6 sm:mt-8");
  const cards = (
    <>
      {children}
      <FaqCard faqs={faqs} />
    </>
  );
  return (
    <PageContainer>
      <PageHeader title={title} description={description} right={right} />
      {subnav}
      {save ? <PageSave className={cn(body, "pb-6")}>{cards}</PageSave> : <div className={body}>{cards}</div>}
    </PageContainer>
  );
}
