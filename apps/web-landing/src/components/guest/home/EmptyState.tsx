import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// THE APP'S EMPTY STATE, imported from the old guest web's
// shared/EmptyState.tsx (MESITA-6436): it centres in the space it is given
// and carries one next step. Not a client module: it holds no state, and its
// `icon` prop is a component, which a server caller could not pass to one.

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
  inline = false,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  /** Primary next step. Omit only when there genuinely isn't one. */
  action?: { label: string; href?: string; onClick?: () => void };
  className?: string;
  /** Inside a panel among other content: keep its own height, don't take
   *  over the page (the Wallet's Credits panel fallback). */
  inline?: boolean;
}) {
  return (
    <div
      data-empty-state={inline ? undefined : ""}
      className={cn(
        "flex min-h-0 flex-1 flex-col items-center justify-center px-6 py-10 text-center",
        className,
      )}
    >
      <span className="bg-primary/10 text-primary flex h-14 w-14 items-center justify-center rounded-2xl">
        <Icon className="h-7 w-7" strokeWidth={2} />
      </span>
      <h3 className="mt-4 text-lg font-semibold tracking-tight">
        {title}
      </h3>
      {description && (
        <p className="text-muted-foreground mt-1.5 max-w-[30ch] text-sm leading-relaxed">
          {description}
        </p>
      )}
      {action &&
        (action.href ? (
          <Button
            asChild
            className="mt-5 text-sm font-semibold active:scale-[0.98]"
          >
            <Link href={action.href}>{action.label}</Link>
          </Button>
        ) : (
          <Button
            type="button"
            onClick={action.onClick}
            className="mt-5 text-sm font-semibold active:scale-[0.98]"
          >
            {action.label}
          </Button>
        ))}
    </div>
  );
}
