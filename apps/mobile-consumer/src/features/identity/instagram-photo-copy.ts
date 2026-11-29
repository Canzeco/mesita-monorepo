// The Instagram photo switch's words (MESITA-5233), one table. The web holds
// the identical table in apps/web-consumer/src/lib/instagram-photo-copy.ts:
// change both together. The server decides the state.

import type { Profile } from "@/features/auth";

export type InstagramPhotoState = NonNullable<Profile["instagramPhotoState"]>;

export const INSTAGRAM_PHOTO_LABEL = "Use my Instagram profile picture on Mesita";

export const INSTAGRAM_PHOTO_LINE: Record<InstagramPhotoState, string> = {
  not_live: "Only with this on, and only when you verify your Instagram. Nothing is read before that.",
  off: "",
  kept: "Your current picture stays. Change it in Me › Profile.",
  own_photo: "You have your own photo, so we won't replace it.",
  copied: "Using your Instagram photo.",
  pending: "We copy it the next time you verify by message.",
  upload: "Upload a photo in Me › Profile.",
};

export const INSTAGRAM_PHOTO_NOT_SAVED =
  "Couldn't save your photo choice. Try again, or Skip and set it in Me › Instagram.";
