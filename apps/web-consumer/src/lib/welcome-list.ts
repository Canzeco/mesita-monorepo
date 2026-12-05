import type { ConsumerProfile } from "@/lib/api/profile";

// THE WELCOME LIST (Pato, 2026-12-04, Genesis C2, MESITA-5748): the three
// things a guest finishes to buy a place's Welcome voucher: a verified
// phone, an Instagram handle, a profile photo. Facts only, read from the
// profile row `consumer-profile-get` answers. Whether a Welcome can be
// bought is the server's answer, never this list's.

export type WelcomeItemId = "phone" | "instagram" | "photo";

export type WelcomeItem = {
  id: WelcomeItemId;
  done: boolean;
  /** The page where the guest finishes it. */
  route: "mePhone" | "meInstagram" | "meProfile";
};

type WelcomeFacts = Pick<ConsumerProfile, "phone_verified" | "instagram_handle" | "avatar_url">;

/** The three items, in the list's order, each done or to do. */
export function welcomeItems(profile: WelcomeFacts): WelcomeItem[] {
  return [
    { id: "phone", done: profile.phone_verified === true, route: "mePhone" },
    { id: "instagram", done: !!profile.instagram_handle?.trim(), route: "meInstagram" },
    { id: "photo", done: !!profile.avatar_url?.trim(), route: "meProfile" },
  ];
}

/** How many of the three are still to do. */
export function welcomeMissing(profile: WelcomeFacts): number {
  return welcomeItems(profile).filter((item) => !item.done).length;
}
