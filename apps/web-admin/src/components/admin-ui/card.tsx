import { cn } from "./cn";
import { Card } from "./ui/card";
import { Chip } from "./chip";

// The one card (MESITA-3948): white, hairline, rounded-2xl, p-4 sm:p-6, no
// shadow. Server-safe. The header is a muted icon, the title, a wrapping
// subtitle and a right slot that stacks under the title below sm. The content
// starts 20px under it on every card (MESITA-7354): the kit owns that distance,
// so a top margin on the first child does nothing.
export function SectionCard({
  id,
  icon,
  title,
  subtitle,
  right,
  tone = "default",
  readOnly = false,
  inset = false,
  className,
  children,
}: {
  /** Scroll/focus target. */
  id?: string;
  /** One glyph (a step number on Multiple Places); the card paints it muted (destructive on a danger card). */
  icon: React.ReactNode;
  title: string;
  subtitle?: React.ReactNode;
  /** Card-level actions or state. */
  right?: React.ReactNode;
  /** `danger` = the DB reset card; it wears a Danger tag. */
  tone?: "default" | "danger";
  /** Values this console shows and cannot change: the card wears a Read-only tag. */
  readOnly?: boolean;
  /** A titled box inside another card (Multiple Places' search results): smaller corner, padding and title. */
  inset?: boolean;
  /** Layout only (margin, width, grid placement). */
  className?: string;
  children?: React.ReactNode;
}) {
  const danger = tone === "danger";
  const Title = inset ? "h3" : "h2";
  return (
    <Card id={id} danger={danger} inset={inset} className={className}>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className={cn("flex items-center gap-2", danger && "text-destructive")}>
            <span
              aria-hidden
              className={cn(
                "inline-flex shrink-0 [&_svg]:h-4 [&_svg]:w-4",
                danger ? "text-destructive" : "text-muted-foreground",
              )}
            >
              {icon}
            </span>
            <Title className={cn("font-display leading-snug font-semibold", inset ? "text-base" : "text-lg")}>{title}</Title>
          </div>
          {subtitle ? (
            <p className="text-muted-foreground mt-1 max-w-3xl text-sm leading-relaxed">{subtitle}</p>
          ) : null}
        </div>
        {right != null || danger || readOnly ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {right}
            {danger ? <Chip tone="danger">Danger</Chip> : null}
            {readOnly ? <Chip>Read-only</Chip> : null}
          </div>
        ) : null}
      </div>
      <div className={cn(inset ? "mt-4" : "mt-5", "empty:hidden [&>:first-child]:mt-0")}>{children}</div>
    </Card>
  );
}

/**
 * Several cards under one heading (MESITA-7354). The only heading a page may
 * put outside a card: the small caps label, an optional line, then the cards at
 * the page's own gap. `columns={2}` is for small sibling cards (Ping's vendors,
 * Database's jobs), side by side from md.
 */
export function CardGroup({
  id,
  title,
  lede,
  columns = 1,
  children,
}: {
  /** The heading's id, which names the region. */
  id: string;
  title: string;
  lede?: React.ReactNode;
  columns?: 1 | 2;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-4">
      <div>
        <h2 id={id} className="text-muted-foreground type-eyebrow">
          {title}
        </h2>
        {lede ? <p className="text-muted-foreground mt-1 max-w-3xl text-sm leading-relaxed">{lede}</p> : null}
      </div>
      <div className={cn("grid min-w-0 grid-cols-1 gap-6", columns === 2 && "md:grid-cols-2")}>{children}</div>
    </section>
  );
}

/** The one stat block: a type-label caption over a display numeral. */
export function Stat({
  label,
  value,
  hint,
  className,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span className="text-muted-foreground type-label font-semibold">{label}</span>
      <span className="font-display text-2xl font-semibold tabular-nums">{value}</span>
      {hint ? <span className="text-muted-foreground type-meta">{hint}</span> : null}
    </div>
  );
}
