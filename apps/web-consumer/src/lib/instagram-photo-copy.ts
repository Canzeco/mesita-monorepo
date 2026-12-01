// The Instagram photo switch's words (MESITA-5233), one table. The phone app
// holds the identical table in
// apps/mobile-consumer/src/features/identity/instagram-photo-copy.ts: change
// both together. The server decides the state (consumer-web-get-profile's
// instagram_photo_state, _shared/instagram-photo.ts photoState).

export type InstagramPhotoState =
  | "not_live"
  | "off"
  | "kept"
  | "own_photo"
  | "copied"
  | "pending"
  | "upload";

// A BUTTON, NOT A SWITCH (Pato, 2026-11-30, MESITA-5301: "download Instagram
// profile photo and use it as Mesita profile picture … you can click it
// multiple times"). The label of the switch before.
export const INSTAGRAM_PHOTO_LABEL = "Use my Instagram photo";

export const INSTAGRAM_PHOTO_LINE: Record<InstagramPhotoState, string> = {
  not_live: "We copy it once you verify your Instagram. Nothing is read before that.",
  off: "",
  kept: "Your current picture stays. Change it in Me › Profile.",
  own_photo: "You have your own photo, so we won't replace it.",
  copied: "Using your Instagram photo.",
  pending: "We copy it the next time you verify by message.",
  upload: "Upload a photo in Me › Profile.",
};

export const INSTAGRAM_PHOTO_NOT_SAVED =
  "Couldn't save your photo choice. Try again, or Skip and set it in Me › Instagram.";
