import { cn } from "./cn";
import { CARD_CLASS } from "./classes";
import { PAGE_BAND_CLASS, PAGE_BODY_CLASS, PageContainer } from "./layout";
import { Skeleton as Bone } from "./ui/skeleton";

/** Content loading: bones, never a spinner (MESITA-4378). A status region
 *  whose hidden text names what is loading; the bones are decoration. */
export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" aria-busy className="flex flex-col gap-3 py-4">
      <span className="sr-only">{label}</span>
      <Bone className="h-4 w-40" />
      <Bone className="h-8 w-full" />
      <Bone className="h-8 w-full" />
      <Bone className="h-8 w-2/3" />
    </div>
  );
}

/** Loading bones shaped like what will land: cards, or a table. */
export function Skeleton({
  variant = "cards",
  count = 2,
  label = "Loading",
  className,
}: {
  variant?: "cards" | "table";
  count?: number;
  /** Accessible name for what is loading. */
  label?: string;
  className?: string;
}) {
  if (variant === "table") {
    return (
      <div role="status" aria-busy className={cn(CARD_CLASS, "flex flex-col gap-3", className)}>
        <span className="sr-only">{label}</span>
        <Bone className="h-4 w-40" />
        {Array.from({ length: 6 }, (_, i) => (
          <Bone key={i} className="h-8 w-full" />
        ))}
      </div>
    );
  }
  return (
    <div role="status" aria-busy className={cn("flex flex-col gap-6 sm:gap-8", className)}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className={cn(CARD_CLASS, "flex flex-col gap-3")}>
          <Bone className="h-4 w-40" />
          <Bone className="h-3 w-64 max-w-full" />
          <Bone className="h-24 w-full" />
        </div>
      ))}
    </div>
  );
}

/**
 * A whole page while it loads (MESITA-3261): the white band with title bones,
 * then bones shaped like the page's body. Without it the previous page stays
 * painted after a rail click.
 */
export function PageSkeleton({ variant = "cards" }: { variant?: "cards" | "table" }) {
  return (
    <PageContainer>
      <div aria-hidden className={PAGE_BAND_CLASS}>
        <div className="flex flex-col gap-1.5">
          <Bone className="h-8 w-40" />
          <Bone className="h-4 w-72 max-w-full" />
        </div>
      </div>
      <div className={`${PAGE_BODY_CLASS} mt-6 sm:mt-8`}>
        <Skeleton variant={variant} />
      </div>
    </PageContainer>
  );
}

/** A list with zero rows says so in place, muted, with an optional action. */
export function EmptyState({
  children,
  action,
  className,
}: {
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("text-muted-foreground flex flex-col items-start gap-3 py-6 text-sm", className)}>
      <p>{children}</p>
      {action}
    </div>
  );
}
