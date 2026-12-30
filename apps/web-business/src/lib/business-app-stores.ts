// Mesita Business's two store addresses (MESITA-7642): the same public Vercel
// values web-landing reads (apps/web-landing/src/lib/app-stores.ts,
// NEXT_PUBLIC_BUSINESS_APP_STORE_URL and NEXT_PUBLIC_BUSINESS_PLAY_STORE_URL),
// set by Pato once the stores accept the app (MESITA-6833, MESITA-7592).
// A value counts only as https on that store's own host; unset or anything
// else, that store is not live and the banner shows no button for it; with
// neither, no banner and no Notifications line on Account (AppBar.tsx,
// AccountSettings.tsx): the app is paused (MESITA-8132).
//
// `process.env.NEXT_PUBLIC_*` must be read literally so Next inlines it into
// the client bundle.

type StoreId = "appStore" | "playStore";

const HOSTS: Record<StoreId, string> = {
  appStore: "apps.apple.com",
  playStore: "play.google.com",
};

/** The value as a store address, or null: https and exactly that store's host. */
export function storeUrl(id: StoreId, raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== HOSTS[id]) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export const BUSINESS_APP_STORE_URL = storeUrl("appStore", process.env.NEXT_PUBLIC_BUSINESS_APP_STORE_URL);
export const BUSINESS_PLAY_STORE_URL = storeUrl("playStore", process.env.NEXT_PUBLIC_BUSINESS_PLAY_STORE_URL);
