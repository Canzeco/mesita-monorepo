import { cn } from "@/lib/utils";

/** The word "mesita." on a dark band, white with its dot in pink, as the
 *  phone app's header draws it (MESITA-8127). The brand's own drawing, so no
 *  font has to load; the dot is the last 5% of its width. The link around it
 *  carries the name. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "block aspect-[432.27/100] h-[22px] bg-[linear-gradient(90deg,#fff_94%,var(--ds-pink-500)_94%)] [mask:url(/brand/wordmark-white.svg)_center/contain_no-repeat]",
        className,
      )}
    />
  );
}
