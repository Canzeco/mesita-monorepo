// The Instagram photo switch's states and button (MESITA-5233). The phone app
// holds its table in
// apps/mobile-consumer/src/features/identity/instagram-photo-copy.ts: change
// both together. The server decides the state (consumer-profile-get's
// instagram_photo_state, _shared/social/instagram-photo.ts photoState).
//
// THE WORDS ARE THE CATALOGS' (MESITA-5819): each state's line is
// `me.instagram.photoLine.<state>` ("off" says nothing), the question before
// a copy is `me.instagram.ask.0…3` and `me.instagram.acknowledge`, in
// apps/web-consumer/src/i18n/locales. The button stays English.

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
