import { Crown } from "lucide-react";
import { DefaultAvatar, SizedImg } from "@mesita/place-profile";
import { SexFace } from "@/components/consumer/SexFace";
import { CARD_BUTTON_BOX } from "@/components/consumer/place-card";
import type { PlaceLikes } from "@/lib/api/places";
import { cn } from "@/lib/utils";

/**
 * HOME'S "LIKE THIS" BAR, WHITE THEN GREY (Pato, 2026-11-29, MESITA-5226: "create a new
 * white bar, instead of red and green … X profile likes this, just as in
 * instagram. max three profiles … the last 3 likes … no name, just profile
 * picture"; then "whatever the profile picture is. If they don't have, then
 * age and sex"):
 *
 *   ┌──────────────────────────────┐
 *   │ (●)(●)(●)(+9)  like this      │   Reserve's height, white, hairline
 *   └──────────────────────────────┘
 *
 * Newest liker on the left. GREY since MESITA-5248 (Pato, 2026-11-30: "a gray
 * button"): it fills whichever of the two slots (Prepay, Reserve) a ranked
 * Home row leaves empty (PlaceRowCard decides). A label, not a link: a tap falls through
 * to the card's stretched link and opens the place.
 */
export function HomeLikesBar({ likes }: { likes: PlaceLikes }) {
  const faces = likes.faces.slice(0, 3);
  const more = Math.max(0, likes.total - faces.length);
  if (faces.length === 0) return null;
  return (
    <span
      className={cn(
        CARD_BUTTON_BOX,
        "bg-muted border-border pointer-events-none flex min-w-0 items-center gap-1.5 border px-1.5",
      )}
      aria-label={`Liked by ${likes.total} ${likes.total === 1 ? "person" : "people"}`}
      data-home-likes={likes.total}
    >
      <span className="flex shrink-0 items-center -space-x-1.5" aria-hidden>
        {faces.map((f, i) => (
          <span key={i} className="ring-muted relative block h-6 w-6 shrink-0 rounded-full ring-2">
            {f.avatarUrl ? (
              <SizedImg src={f.avatarUrl} size="thumb" alt="" className="h-6 w-6 rounded-full object-cover" />
            ) : f.age != null ? (
              <SexFace sex={f.sex} age={f.age} className="h-6 w-6 type-meta" />
            ) : (
              <span className="block h-6 w-6 overflow-hidden rounded-full">
                <DefaultAvatar className="h-full w-full" />
              </span>
            )}
            {f.guestClass === "vip" ? (
              <span className="bg-foreground text-background ring-muted absolute -bottom-0.5 -left-0.5 flex h-3 w-3 items-center justify-center rounded-full ring-1">
                <Crown className="h-2 w-2" strokeWidth={2.5} />
              </span>
            ) : null}
          </span>
        ))}
        {more > 0 ? (
          <span className="bg-card text-muted-foreground ring-muted relative flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-1 type-meta font-semibold tabular-nums ring-2">
            +{more > 99 ? "99" : more}
          </span>
        ) : null}
      </span>
      <span className="text-foreground min-w-0 truncate text-xs font-semibold">
        {likes.total === 1 ? "likes this" : "like this"}
      </span>
    </span>
  );
}
