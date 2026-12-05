// The Instagram photo switch's words (MESITA-5233), one table. The web holds
// the identical table in apps/web-consumer/src/lib/instagram-photo-copy.ts:
// change both together. The server decides the state.

import type { Profile } from "@/features/auth";
import i18n from "@/lib/i18n/config";

export type InstagramPhotoState = NonNullable<Profile["instagramPhotoState"]>;

// A BUTTON, NOT A SWITCH (Pato, 2026-11-30, MESITA-5301: "download Instagram
// profile photo and use it as Mesita profile picture … you can click it
// multiple times"). The label of the switch before.
export const INSTAGRAM_PHOTO_LABEL = "Use my Instagram photo";

// The words are the catalogs' (MESITA-5833), the web's me.instagram.photoLine:
// each state names its key, "" for none; the screen reads it with t().
export const INSTAGRAM_PHOTO_LINE: Record<InstagramPhotoState, string> = {
  not_live: "me.instagram.photoLine.not_live",
  off: "",
  kept: "me.instagram.photoLine.kept",
  // MESITA-5342: a tap copies it now, verified or not, over any photo.
  own_photo: "me.instagram.photoLine.own_photo",
  copied: "me.instagram.photoLine.copied",
  pending: "me.instagram.photoLine.pending",
  upload: "me.instagram.photoLine.upload",
};

/** Read when thrown, in the guest's language (MESITA-5833). */
export const instagramPhotoNotSaved = (): string => i18n.t("me.instagram.photoNotSaved");

// THE ASK BEFORE A COPY (Pato, 2026-12-01, MESITA-5342: "an intelligent
// confirmation modal to avoid surprises … I acknowledge … this account is my
// personal account"). Verification is off for now, so the tick is the
// guest's word that the account is theirs; Use photo waits for it.
// Read at render, in the guest's language (MESITA-5833, the web's me.instagram.ask).
export const PHOTO_ASK_POINTS = (handle: string): string[] => [
  i18n.t("me.instagram.ask.0", { handle }),
  i18n.t("me.instagram.ask.1"),
  i18n.t("me.instagram.ask.2"),
  i18n.t("me.instagram.ask.3"),
];

export const PHOTO_ASK_ACKNOWLEDGE = (handle: string): string => i18n.t("me.instagram.acknowledge", { handle });
