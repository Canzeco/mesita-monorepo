import { cn } from "@/lib/utils";

// THE ONE STATUS (MESITA-8263): the design system's StatusBox. A 12px
// semibold word on its tone's own ground, a capsule. Status is the one place
// colour outside pink, white and dark says something; the word always shows.
const TONE = {
  green: "bg-ds-status-green text-ds-status-green-ink",
  amber: "bg-ds-status-amber text-ds-status-amber-ink",
  grey: "bg-ds-status-grey text-ds-status-grey-ink",
} as const;
export type StatusTone = keyof typeof TONE;

export const statusLook = (tone: StatusTone, className?: string) =>
  cn(
    "inline-flex items-center gap-1 rounded-full px-3 py-1 text-ds-caption-1 font-semibold whitespace-nowrap",
    TONE[tone],
    className,
  );

export function StatusBox({
  tone,
  children,
  ...rest
}: React.ComponentProps<"span"> & { tone: StatusTone }) {
  return (
    <span {...rest} className={statusLook(tone, rest.className)}>
      {children}
    </span>
  );
}
