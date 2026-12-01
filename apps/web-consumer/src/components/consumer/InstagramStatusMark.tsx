import { Check, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

// TWO STATES, NOTHING IN BETWEEN (Pato, 2026-11-30, MESITA-5296: "if verified
// use black box with white palomita (check mark), if not verified use yellow
// box with warning sign … there is not in between"). Every handle a guest
// sees wears this beside it: Social's rows, the person card, Me. Verified =
// a DM proved the account (`instagram_proved_at`).

export function InstagramStatusMark({
  verified,
  size = "sm",
  className,
}: {
  verified: boolean;
  /** sm: a feed row's 14px box; md: a pill's 18px box. */
  size?: "sm" | "md";
  className?: string;
}) {
  const box = size === "md" ? "h-[18px] w-[18px] rounded-[5px]" : "h-3.5 w-3.5 rounded-[4px]";
  const glyph = size === "md" ? "h-3 w-3" : "h-2.5 w-2.5";
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center",
        box,
        verified ? "bg-black text-white" : "bg-[#FACC15] text-black",
        className,
      )}
      role="img"
      aria-label={verified ? "Verified" : "Not verified"}
      title={verified ? "Verified" : "Not verified"}
      data-instagram-mark={verified ? "verified" : "not-verified"}
    >
      {verified ? (
        <Check className={glyph} strokeWidth={3.5} aria-hidden />
      ) : (
        <TriangleAlert className={glyph} strokeWidth={2.75} aria-hidden />
      )}
    </span>
  );
}
