import { cn } from "@/lib/utils";

// THE app spinner, imported from the old guest web (MESITA-6436). Every in-flight surface — route transitions, client
// fetches, button pending states — renders this exact ring so loading reads
// as one deliberate brand gesture instead of a grab-bag of Loader2 sizes.
// Muted track + primary head keeps it visible on both bg-background and
// bg-card without per-surface tuning.

const SIZE = {
  sm: "h-4 w-4 border-2",
  md: "h-6 w-6 border-2",
  lg: "h-8 w-8 border-[3px]",
} as const;

export function Spinner({
  size = "md",
  label = "Loading",
  className,
}: {
  size?: keyof typeof SIZE;
  label?: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-label={label}
      className={cn(
        "border-muted border-t-primary animate-spin rounded-full",
        SIZE[size],
        className,
      )}
    />
  );
}
