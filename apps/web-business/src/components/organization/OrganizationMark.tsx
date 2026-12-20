import { initialsOf } from "@/lib/initials";
import { cn } from "@/lib/utils";

/** An organization's round mark: its logo (Pato, 2026-12-20, MESITA-7537),
 *  whole on white, never cropped; else its initials. `className` gives the
 *  size and, for the initials, the colors. */
export function OrganizationMark({ name, logo, className, children }: { name: string | null; logo: string | null | undefined; className: string; /** Drawn when there is neither. */ children?: React.ReactNode }) {
  return (
    <span aria-hidden className={cn("grid shrink-0 place-items-center overflow-hidden rounded-full font-bold", className, logo && "border-border border bg-white")}>
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logo} alt="" className="size-full object-contain p-[10%]" />
      ) : (
        (name ? initialsOf(name, null) : "") || children
      )}
    </span>
  );
}
