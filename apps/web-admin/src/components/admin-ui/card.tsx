import { cn } from "./cn";
import { Card } from "./ui/card";
import { Chip } from "./chip";

// The one card (MESITA-3948), on the design system's SectionCard (MESITA-7627):
// white, a 22px corner, 20px in, no border and no shadow on the grey page.
// Server-safe. The header is a 40px tint-soft icon chip (status-red on a
// danger card), a 17px semibold title, a wrapping 13px muted subtitle and a
// right slot that stacks under the title below sm. The content starts 16px
// under it on every card (MESITA-7354): the kit owns that distance, so a top
// margin on the first child does nothing.
export function SectionCard({
  id,
  icon,
  title,
  subtitle,
  right,
  tone = "default",
  readOnly = false,
  className,
  children,
}: {
  /** Scroll/focus target. */
  id?: string;
  /** One glyph; the card paints it in a tint-soft chip (status-red on a danger card). */
  icon: React.ReactNode;
  title: string;
  subtitle?: React.ReactNode;
  /** Card-level actions or state. */
  right?: React.ReactNode;
  /** `danger` = the DB reset card; it wears a Danger tag. */
  tone?: "default" | "danger";
  /** Values this console shows and cannot change: the card wears a Read-only tag. */
  readOnly?: boolean;
  /** Layout only (margin, width, grid placement). */
  className?: string;
  children?: React.ReactNode;
}) {
  const danger = tone === "danger";
  return (
    <Card id={id} danger={danger} className={className}>
      <div className="flex flex-col gap-ds-md sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 items-center gap-ds-md">
          <span
            aria-hidden
            className={cn(
              "rounded-ds-md inline-flex size-10 shrink-0 items-center justify-center [&_svg]:h-5 [&_svg]:w-5",
              danger ? "bg-ds-status-red text-ds-status-red-ink" : "bg-ds-tint-soft text-ds-tint-soft-text",
            )}
          >
            {icon}
          </span>
          <div className="min-w-0 flex-1">
            <h2 className={cn("text-ds-headline font-sans font-semibold", danger && "text-ds-danger")}>{title}</h2>
            {subtitle ? <p className="text-ds-muted text-ds-footnote max-w-3xl">{subtitle}</p> : null}
          </div>
        </div>
        {right != null || danger || readOnly ? (
          <div className="flex shrink-0 flex-wrap items-center gap-ds-sm">
            {right}
            {danger ? <Chip tone="danger">Danger</Chip> : null}
            {readOnly ? <Chip>Read-only</Chip> : null}
          </div>
        ) : null}
      </div>
      <div className={"mt-ds-lg empty:hidden [&>:first-child]:mt-0"}>{children}</div>
    </Card>
  );
}

/**
 * Several cards under one heading (MESITA-7354). The only heading a page may
 * put outside a card: the design system's group header (13px semibold muted
 * capitals, MESITA-7627), an optional line, then the cards at the page's own
 * gap. `columns={2}` is for small sibling cards (Ping's vendors,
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
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-ds-sm">
      <div className="px-ds-lg">
        <h2 id={id} className="text-ds-muted text-ds-eyebrow font-sans font-semibold uppercase">
          {title}
        </h2>
        {lede ? <p className="text-ds-muted text-ds-footnote mt-ds-xs max-w-3xl">{lede}</p> : null}
      </div>
      <div className={cn("grid min-w-0 grid-cols-1 gap-ds-2xl", columns === 2 && "md:grid-cols-2")}>{children}</div>
    </section>
  );
}

/** The one stat block, a cell of the design system's StatGrid (MESITA-7627):
 *  a 13px muted label over a money-title numeral, a 13px muted line under it. */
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
    <div className={cn("flex min-w-0 flex-col gap-ds-xs", className)}>
      <span className="text-ds-muted text-ds-footnote">{label}</span>
      <span className="text-ds-money-title font-bold tabular-nums">{value}</span>
      {hint ? <span className="text-ds-muted text-ds-footnote">{hint}</span> : null}
    </div>
  );
}
