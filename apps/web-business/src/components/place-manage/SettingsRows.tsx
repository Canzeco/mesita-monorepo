// The console's one settings card (MESITA-6301; Profile, Payments and Account
// wear it too, MESITA-6781): a Fraunces title (at most one grey line, one
// quiet action at its end), then hairline rows of label · value · at most one
// quiet action. The label column has one width from sm, so values line up
// across every card; on a phone the label sits above the value and the action
// under it.

import { Card, CARD_TITLE_CLASS } from "@/components/shell/Page";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { word } from "@/i18n/word";

/** The quiet outlined button a row's action wears (Change, Invite editor):
 *  32px, small type (Pato, 2026-12-18, MESITA-7453: "why are all buttons so big"). */
export const ROW_ACTION_CLASS = cn(
  "border-border bg-card hover:bg-muted inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-3 text-[0.8125rem] font-medium whitespace-nowrap transition-colors disabled:opacity-50",
  FOCUS_RING_CLASS,
);

/** A row's padding, shared with rows that draw their own content (people). */
export const ROW_PAD = "px-4 py-4 sm:px-6";

/** The card and its title; `children` draw their own rows or table. */
export function PlainCard({
  id,
  title,
  sub,
  right,
  children,
  className,
}: {
  id?: string;
  title: React.ReactNode;
  sub?: React.ReactNode;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div id={id} className="scroll-mt-4">
      <Card className={cn("flex flex-col overflow-hidden p-0 sm:p-0", className)}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4.5 pb-3.5 sm:px-6 sm:pt-5 sm:pb-4">
          <div className="min-w-0 flex-1 basis-56">
            <h2 className={CARD_TITLE_CLASS}>{title}</h2>
            {sub ? <p className="text-muted-foreground mt-1 text-sm">{sub}</p> : null}
          </div>
          {right}
        </div>
        {children}
      </Card>
    </div>
  );
}

export function SettingsCard({ children, ...card }: Parameters<typeof PlainCard>[0]) {
  return (
    <PlainCard {...card}>
      <ul className="@container divide-hairline border-hairline divide-y border-t">{children}</ul>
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
        "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 text-sm @md:grid-cols-[7.5rem_minmax(0,1fr)_auto] @2xl:grid-cols-[11rem_minmax(0,1fr)_auto] @2xl:gap-x-6",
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
  return <span className="text-muted-foreground text-[0.8125rem]">{word("profile.label.from")}{" "}{whose}</span>;
}
