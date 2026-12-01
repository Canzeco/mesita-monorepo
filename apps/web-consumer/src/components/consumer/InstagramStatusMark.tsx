import { Check, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

// TWO STATES, NOTHING IN BETWEEN (Pato, 2026-11-30, MESITA-5296: "if verified
// use black box with white palomita (check mark), if not verified use yellow
// box with warning sign … there is not in between"). Every handle a guest
// sees wears this beside it: Social's rows, the person card, Me. Verified =
// a DM proved the account (`instagram_proved_at`).
// A CIRCLE THE INSTAGRAM BADGE'S SIZE (Pato, 2026-11-30, MESITA-5306: "must
// be a circle the same size as instagram circle box … black means verified
// account on Mesita, not … verified in Instagram (blue)"): 20px beside a
// handle, as InstagramBadge's h-5; 14px in a feed row. Black ✓ is Mesita's
// own mark, never Instagram's blue check.

export function InstagramStatusMark({
  verified,
  size = "sm",
  className,
}: {
  verified: boolean;
  /** sm: a feed row's 14px circle; md: a pill's 20px circle (the badge's). */
  size?: "sm" | "md";
  className?: string;
}) {
  const box = size === "md" ? "h-5 w-5 rounded-full" : "h-3.5 w-3.5 rounded-full";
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
      aria-label={verified ? "Verified on Mesita" : "Not verified on Mesita"}
      title={verified ? "Verified on Mesita" : "Not verified on Mesita"}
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
