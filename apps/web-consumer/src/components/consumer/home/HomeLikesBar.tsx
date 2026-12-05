"use client";

import type { TFunction } from "i18next";
import { DefaultAvatar, SizedImg } from "@mesita/place-profile";
import { useLocale, useT } from "@/i18n/useT";
import { CARD_BUTTON_BOX } from "@/components/consumer/place-card";
import type { PlaceLikes } from "@/lib/api/places";
import { cn } from "@/lib/utils";

/** The sentence beside the faces, and the bar's accessible label (MESITA-5687):
 *  "Ana likes this" · "Ana and 1 other like this" · "Ana and 7,012 others like
 *  this". Null when the answer names no lead (an older answer, or a lead who
 *  gave no first name): the bar then reads as it did before the name.
 *  IN THE GUEST'S LANGUAGE (MESITA-5818): `home.likes.*` of the catalogs, a
 *  plural form per language, the number written the language's way. */
export function likesSentence(likes: PlaceLikes, t: TFunction, locale = "en-US"): string | null {
  const name = likes.lead?.name?.trim();
  if (!name) return null;
  const others = Math.max(0, Math.trunc(likes.total) - 1);
  if (others === 0) return t("home.likes.one", { name });
  return t("home.likes.others", { name, count: others, others: others.toLocaleString(locale) });
}

/**
 * HOME'S LIKES PREVIEW (Pato, 2026-12-04, Genesis J2, MESITA-5687: "one name,
 * up to three profile photos, and the total number of likes, for example 'Ana
 * and 7,012 others like this'"; it reverses MESITA-5226 and MESITA-5332's "no
 * name, just profile picture"):
 *
 *   (●)(●)(AM)  Ana and 7,012 others like this
 *
 * No box, Reserve's height (MESITA-5332). The faces and their order are the
 * server's answer (ranked and stored, MESITA-5601): the bar never sorts or
 * filters, and the name is the first face's. A face is the photo, else its
 * initials in the same disc; never the age and sex disc, never an empty one.
 * One line: the words truncate, the faces keep their size. A label, not a
 * link: a tap falls through to the card's stretched link and opens the place.
 */
export function HomeLikesBar({ likes }: { likes: PlaceLikes }) {
  const t = useT();
  const locale = useLocale();
  const faces = likes.faces.slice(0, 3);
  if (faces.length === 0) return null;
  const sentence = likesSentence(likes, t, locale === "en" ? "en-US" : locale);
  return (
    <span
      className={cn(CARD_BUTTON_BOX, "pointer-events-none flex min-w-0 items-center gap-1.5")}
      role="img"
      aria-label={sentence ?? t("home.likes.label", { count: likes.total })}
      data-home-likes={likes.total}
    >
      <span className="flex shrink-0 items-center -space-x-1.5" aria-hidden>
        {faces.map((f, i) => {
          const initials = f.initials?.trim().slice(0, 2).toUpperCase();
          return (
            <span key={i} className="ring-card relative block h-6 w-6 shrink-0 rounded-full ring-2">
              {f.avatarUrl ? (
                <SizedImg src={f.avatarUrl} size="thumb" alt="" className="h-6 w-6 rounded-full object-cover" />
              ) : initials ? (
                <span
                  className="bg-muted text-foreground flex h-6 w-6 items-center justify-center rounded-full type-meta leading-none font-semibold"
                  data-like-initials
                >
                  {initials}
                </span>
              ) : (
                // No photo and no name to take initials from (or an older
                // answer without them): the one no-photo face.
                <DefaultAvatar className="h-6 w-6" />
              )}
            </span>
          );
        })}
      </span>
      <span className="text-foreground min-w-0 truncate text-xs font-semibold">
        {sentence ?? t("home.likes.noName", { count: likes.total })}
      </span>
    </span>
  );
}
