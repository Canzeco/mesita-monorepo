// General's one card pattern (MESITA-6301, Pato's design review of
// 2026-12-07): a card is a Fraunces title (and at most one grey line), then
// hairline rows of label · value · at most one quiet action. The label column
// has one width from sm, so values line up across every card on the page; on
// a phone the label sits above the value and the action under it.

import { Card } from "@/components/shell/Page";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

/** The quiet outlined pill a row's action wears (Change, Invite editor). */
export const ROW_ACTION_CLASS = cn(
  "border-border bg-card hover:bg-muted inline-flex h-10 shrink-0 items-center justify-center rounded-full border px-4 text-sm font-semibold whitespace-nowrap transition-colors disabled:opacity-50",
  FOCUS_RING_CLASS,
);

/** A row's padding, shared with rows that draw their own content (people). */
export const ROW_PAD = "px-5 py-4 sm:px-6";

export function SettingsCard({
  title,
  sub,
  children,
  className,
}: {
  title: string;
  sub?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn("flex flex-col p-0 sm:p-0", className)}>
      <div className="px-5 pt-5 pb-3 sm:px-6">
        <h2 className="font-display text-base font-semibold">{title}</h2>
        {sub ? <p className="text-muted-foreground mt-0.5 text-sm">{sub}</p> : null}
      </div>
      <ul className="divide-border border-border divide-y border-t">{children}</ul>
    </Card>
  );
}

export function SettingsRow({
  label,
  children,
  action,
  ...rest
}: {
  label: string;
  children: React.ReactNode;
  action?: React.ReactNode;
} & React.HTMLAttributes<HTMLLIElement>) {
  return (
    <li
      {...rest}
      className={cn(
        "grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-[11rem_minmax(0,1fr)_auto] sm:items-center",
        ROW_PAD,
        rest.className,
      )}
    >
      <span className="text-muted-foreground">{label}</span>
      <div className="min-w-0">{children}</div>
      {action ? <div className="flex flex-wrap items-center gap-2 sm:justify-end">{action}</div> : <span className="hidden sm:block" />}
    </li>
  );
}
