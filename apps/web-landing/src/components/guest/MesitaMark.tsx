import { cn } from "@/lib/utils";

/** The M in the colour of the words around it, shaped like a menu icon. */
export function MesitaMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "bg-current [mask:url(/brand/mark-white.svg)_center/contain_no-repeat]",
        className,
      )}
    />
  );
}
