// The guest app's two store addresses (MESITA-6620, split from MESITA-6443):
// one module that /app, its phone redirect and the Business page's store
// buttons all read. Each comes from a public Vercel env value, set by Pato on
// launch day once the store accepts the app. Unset, or not an https address
// on that store's own host, a store counts as not live and every page that
// reads it is exactly its pre-launch self.
//
// `process.env.NEXT_PUBLIC_*` must be read literally so Next inlines it into
// the client bundle.

type StoreId = "appStore" | "playStore";

type LiveStore = { id: StoreId; href: string };

const HOSTS: Record<StoreId, string> = {
  appStore: "apps.apple.com",
  playStore: "play.google.com",
};

/** The value as a store address, or null: https and exactly that store's host. */
function storeUrl(id: StoreId, raw: string | undefined): string | null {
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

export const APP_STORE_URL = storeUrl(
  "appStore",
  process.env.NEXT_PUBLIC_APP_STORE_URL,
);
export const PLAY_STORE_URL = storeUrl(
  "playStore",
  process.env.NEXT_PUBLIC_PLAY_STORE_URL,
);

// Mesita Mini's own two addresses (MESITA-8107), under the same rule.
export const MINI_APP_STORE_URL = storeUrl(
  "appStore",
  process.env.NEXT_PUBLIC_MINI_APP_STORE_URL,
);
export const MINI_PLAY_STORE_URL = storeUrl(
  "playStore",
  process.env.NEXT_PUBLIC_MINI_PLAY_STORE_URL,
);

/** Mesita Business's two store addresses (MESITA-6841; the apps split in
 *  MESITA-6832): the same rules, their own env values. */
export const BUSINESS_APP_STORE_URL = storeUrl(
  "appStore",
  process.env.NEXT_PUBLIC_BUSINESS_APP_STORE_URL,
);
export const BUSINESS_PLAY_STORE_URL = storeUrl(
  "playStore",
  process.env.NEXT_PUBLIC_BUSINESS_PLAY_STORE_URL,
);

/** The stores the guest app is live in, App Store first; empty until launch. */
export const LIVE_STORES: readonly LiveStore[] = [
  ...(APP_STORE_URL ? [{ id: "appStore" as const, href: APP_STORE_URL }] : []),
  ...(PLAY_STORE_URL
    ? [{ id: "playStore" as const, href: PLAY_STORE_URL }]
    : []),
];

/** Where /app sends this phone, by its user agent: an iPhone, iPad or iPod to
 *  the App Store, an Android to Google Play, each only once that store is set.
 *  Anything else (a desktop, a store not yet set) stays on /app. */
export function storeForUserAgent(
  userAgent: string | null | undefined,
): string | null {
  const ua = userAgent ?? "";
  if (/iPhone|iPad|iPod/.test(ua)) return APP_STORE_URL;
  if (/Android/.test(ua)) return PLAY_STORE_URL;
  return null;
}
