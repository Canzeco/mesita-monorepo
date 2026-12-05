import type { Profile } from "@/features/auth";

// THE WELCOME LIST (Genesis C2, MESITA-5748, the web's lib/welcome-list.ts):
// the three things a guest finishes to buy a place's Welcome voucher: a
// verified phone, an Instagram handle, a profile photo. Facts only, read
// from the profile; whether a Welcome can be bought is the server's answer.

export type WelcomeItemId = "phone" | "instagram" | "photo";

export type WelcomeItem = { id: WelcomeItemId; done: boolean };

type WelcomeFacts = Pick<Profile, "phoneVerified" | "instagramHandle" | "avatarUrl">;

/** The three items, in the list's order, each done or to do. */
export function welcomeItems(profile: WelcomeFacts): WelcomeItem[] {
  return [
    { id: "phone", done: profile.phoneVerified },
    { id: "instagram", done: !!profile.instagramHandle?.trim() },
    { id: "photo", done: !!profile.avatarUrl?.trim() },
  ];
}

/** How many of the three are still to do. */
export function welcomeMissing(profile: WelcomeFacts): number {
  return welcomeItems(profile).filter((item) => !item.done).length;
}
