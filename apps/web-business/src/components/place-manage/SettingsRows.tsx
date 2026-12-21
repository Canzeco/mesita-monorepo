// The console's one settings card (MESITA-6301; Profile, Payments and Account
// wear it too, MESITA-6781): a Fraunces title (at most one grey line, one
// quiet action at its end), then hairline rows of label · value · at most one
// quiet action. The label column has one width from sm, so values line up
// across every card; on a phone the label sits above the value and the action
// under it.

import { StorefrontIcon } from "@phosphor-icons/react/dist/ssr";
import { Card, CARD_TITLE_CLASS } from "@/components/shell/Page";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { word } from "@/i18n/word";

/** The quiet outlined button a row's action wears (Change, Invite editor):
 *  32px, small type (Pato, 2026-12-18, MESITA-7453: "why are all buttons so big"). */
export const ROW_ACTION_CLASS = cn(
  "border-border bg-card hover:bg-muted inline-flex h-8 shrink-0 items-center justify-center gap-2 rounded-lg border px-3 text-ds-footnote font-medium whitespace-nowrap transition-colors disabled:opacity-50",
  FOCUS_RING_CLASS,
);

/** A row's padding, shared with rows that draw their own content (people). */
export const ROW_PAD = "px-4 py-4 sm:px-6";

/** A row's buttons on the Organizations and Places pages (MESITA-7533): the
 *  quiet pill, the one main action, and a word with no box. They sit above the
 *  link that covers the row. */
const ROW_PILL_BASE = cn(
  "relative z-10 inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-full border px-4 text-ds-subhead font-semibold whitespace-nowrap transition-colors disabled:opacity-50",
  FOCUS_RING_CLASS,
);
export const ROW_PILL = cn(ROW_PILL_BASE, "border-border bg-card hover:bg-muted");
export const ROW_PILL_MAIN = cn(ROW_PILL_BASE, "border-transparent bg-action-business text-action-business-foreground hover:bg-action-business/90");
/** The Places page's one button (MESITA-7544): Add a place, and Cancel beside the search. */
export const HEAD_BUTTON = cn("inline-flex h-11 shrink-0 items-center gap-2 rounded-full border px-5 text-ds-subhead font-semibold whitespace-nowrap transition-colors", FOCUS_RING_CLASS);
export const ROW_WORD = cn(
  "text-muted-foreground hover:text-foreground relative z-10 inline-flex h-9 shrink-0 items-center rounded-lg px-2 text-ds-subhead font-semibold whitespace-nowrap transition-colors disabled:opacity-50",
  FOCUS_RING_CLASS,
);
/** One thing per row on those pages: 64px, its 40px face on the left. */
export const ROW_LINE = "relative flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-ds-subhead sm:px-6";

/** A module's table columns (MESITA-7548): the middle one, the state and the
 *  row's actions, each one width so rows line up under the column heads. */
export const COL_MID = "text-muted-foreground w-36 shrink-0 truncate max-md:hidden";
export const COL_STATE = "flex w-28 shrink-0 items-center";
export const COL_ACTS = "flex w-44 shrink-0 flex-wrap items-center justify-end gap-x-1 max-sm:ml-auto max-sm:w-auto";

/** One module of the organization's page (Pato, 2026-12-20, MESITA-7548:
 *  "cleaner, more modular"): a white box with its title, its count and its
 *  one button in its own top line, what that button opens, then a table with
 *  column heads. */
export function Module({
  id,
  title,
  count,
  right,
  open,
  heads,
  children,
}: {
  id?: string;
  title: string;
  count?: number | null;
  right?: React.ReactNode;
  /** What the module's button opened: a search, a form. */
  open?: React.ReactNode;
  /** The first, middle and state columns' names. */
  heads?: [string, string, string];
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24">
      <Card className="overflow-hidden p-0 sm:p-0">
        <div className="flex min-h-17 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-6">
          <h2 className="font-sans text-ds-body font-bold">{title}</h2>
          {count != null ? <span className="text-muted-foreground text-ds-subhead tabular-nums">{count}</span> : null}
          <span className="flex-1" />
          {right}
        </div>
        {open ? <div className="border-hairline bg-muted/40 border-t">{open}</div> : null}
        {heads ? (
          <div className="border-hairline bg-muted/40 text-muted-foreground flex items-center gap-x-4 border-t type-eyebrow px-4 py-3 max-sm:hidden sm:px-6">
            <span className="min-w-0 flex-1">{heads[0]}</span>
            <span className={COL_MID}>{heads[1]}</span>
            <span className={COL_STATE}>{heads[2]}</span>
            <span className={COL_ACTS} />
          </div>
        ) : null}
        <div className="border-hairline border-t empty:hidden">{children}</div>
      </Card>
    </section>
  );
}

/** In use, or Switch (MESITA-7544): not a button, the row's link is the switch. */
export function UseState({ on }: { on: boolean }) {
  return on ? (
    <span className="bg-muted inline-flex h-7 items-center rounded-full px-3 text-ds-footnote font-semibold whitespace-nowrap">{word("places.label.inUse")}</span>
  ) : (
    <span className="border-border bg-card inline-flex h-9 items-center rounded-full border px-4 text-ds-subhead font-semibold whitespace-nowrap">{word("places.label.switch")}</span>
  );
}

/** The card and its title; `children` draw their own rows or table. `outside`
 *  (MESITA-7533): the title is a small grey line over the card, as Account's. */
export function PlainCard({
  id,
  title,
  sub,
  right,
  children,
  className,
  outside = false,
  big = false,
  lead,
}: {
  id?: string;
  title: React.ReactNode;
  sub?: React.ReactNode;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  outside?: boolean;
  /** With `outside` (Places, MESITA-7544): a 20px ink title over its grey
   *  line, the one action at its right. */
  big?: boolean;
  /** Between the title and the rows: a form that adds one. */
  lead?: React.ReactNode;
}) {
  if (outside && big) {
    return (
      <section id={id} className="scroll-mt-24">
        <div className="mx-1 mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="min-w-0 flex-[1_1_14rem]">
            <h2 className="font-sans text-ds-title-3 font-bold break-words">{title}</h2>
            {sub ? <p className="text-muted-foreground mt-0.5 text-ds-subhead">{sub}</p> : null}
          </div>
          {right}
        </div>
        <Card className={cn("overflow-hidden p-0 sm:p-0", className)}>{children}</Card>
      </section>
    );
  }
  if (outside) {
    return (
      <section id={id} className="scroll-mt-24">
        <div className="mx-1 mb-3 flex items-baseline justify-between gap-3">
          <h2 className="text-muted-foreground min-w-0 font-sans text-ds-subhead font-semibold break-words">{title}</h2>
          {right}
        </div>
        {sub ? <p className="text-muted-foreground mx-1 -mt-1 mb-3 text-ds-subhead">{sub}</p> : null}
        {lead ? <div className="mb-3">{lead}</div> : null}
        <Card className={cn("overflow-hidden p-0 sm:p-0", className)}>{children}</Card>
      </section>
    );
  }
  return (
    <div id={id} className="scroll-mt-4">
      <Card className={cn("flex flex-col overflow-hidden p-0 sm:p-0", className)}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-5 pb-4 sm:px-6 sm:pt-5 sm:pb-4">
          <div className="min-w-0 flex-1 basis-56">
            <h2 className={CARD_TITLE_CLASS}>{title}</h2>
            {sub ? <p className="text-muted-foreground mt-1 text-ds-subhead">{sub}</p> : null}
          </div>
          {right}
        </div>
        {lead ? <div className="px-4 pb-4 sm:px-6">{lead}</div> : null}
        {children}
      </Card>
    </div>
  );
}

export function SettingsCard({ children, ...card }: Parameters<typeof PlainCard>[0]) {
  return (
    <PlainCard {...card}>
      <ul className={cn("@container divide-hairline border-hairline divide-y", !card.outside && "border-t")}>{children}</ul>
    </PlainCard>
  );
}

export function SettingsRow({
  label,
  children,
  action,
  ...rest
}: {
  label: React.ReactNode;
  children: React.ReactNode;
  action?: React.ReactNode;
} & React.HTMLAttributes<HTMLLIElement>) {
  return (
    <li
      {...rest}
      className={cn(
        // Sized by the card, not the window: General puts two cards side by
        // side. Narrow, the label and its control share the first line.
        "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 text-ds-subhead @md:grid-cols-[7.5rem_minmax(0,1fr)_auto] @2xl:grid-cols-[11rem_minmax(0,1fr)_auto] @2xl:gap-x-6",
        ROW_PAD,
        rest.className,
      )}
    >
      <span className="text-muted-foreground">{label}</span>
      <div className={cn("order-last col-span-2 min-w-0 @md:order-none", action && "@md:col-span-1")}>{children}</div>
      {action ? <div className="flex flex-wrap items-center justify-end gap-2">{action}</div> : null}
    </li>
  );
}

/** A value Mesita reads from elsewhere and the owner can't edit: whose it is. */
export function FromNote({ whose = "Google" }: { whose?: "Google" | "Mesita" | "Foursquare" }) {
  return <span className="text-muted-foreground text-ds-footnote">{word("profile.label.from")}{" "}{whose}</span>;
}

/** How many rows, at the end of a title that sits outside its card. */
export function RowCount({ n }: { n: number }) {
  return <span className="text-muted-foreground shrink-0 text-ds-subhead tabular-nums">{n}</span>;
}

/** A place's 40px photo on a row, or a shop when it has none. */
export function PlaceFace({ photo }: { photo: string | null }) {
  return photo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={photo} alt="" className="size-10 shrink-0 rounded-md object-cover" />
  ) : (
    <span className="bg-muted text-muted-foreground grid size-10 shrink-0 place-items-center rounded-md" aria-hidden>
      <StorefrontIcon size={20} />
    </span>
  );
}
