// The Instagram photo switch's words (MESITA-5233), one table. The phone app
// holds the identical table in
// apps/mobile-consumer/src/features/identity/instagram-photo-copy.ts: change
// both together. The server decides the state (consumer-web-get-profile's
// instagram_photo_state, _shared/social/instagram-photo.ts photoState).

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
  not_live: "Using your Instagram photo isn't available right now.",
  off: "",
  kept: "Your current picture stays. Change it in Me › Profile.",
  // MESITA-5342: a tap copies it now, verified or not, over any photo.
  own_photo: "Copying your Instagram photo. It shows in a minute; if not, try again in an hour.",
  copied: "Using your Instagram photo.",
  pending: "Copying your Instagram photo. It shows in a minute; if not, try again in an hour.",
  upload: "Upload a photo in Me › Profile.",
};

export const INSTAGRAM_PHOTO_NOT_SAVED =
  "Couldn't save your photo choice. Try again, or Skip and set it in Me › Instagram.";

// THE ASK BEFORE A COPY (Pato, 2026-12-01, MESITA-5342: "an intelligent
// confirmation modal to avoid surprises … I acknowledge … this account is my
// personal account"). Verification is off for now, so the tick is the
// guest's word that the account is theirs; Use photo waits for it.
export const PHOTO_ASK_POINTS = (handle: string): string[] => [
  `We copy the public profile picture of @${handle} and make it your Mesita photo.`,
  "It replaces the photo you have now. You can change it any time in Me › Profile.",
  "Other guests can see your photo.",
  "You can do this once an hour.",
];

export const PHOTO_ASK_ACKNOWLEDGE = (handle: string): string =>
  `@${handle} is my own Instagram account, and I agree to Mesita using its profile picture as my photo.`;
