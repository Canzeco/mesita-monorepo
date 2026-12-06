export const URL_FIELDS = [
  "website_url",
  "instagram_url",
  "facebook_url",
  "whatsapp_url",
  "opentable_url",
  "uber_eats_url",
] as const;

export type UrlField = (typeof URL_FIELDS)[number];

/** The longest URL any place field stores. */
export const MAX_URL_LEN = 2048;

/** The hosts a channel field may point at (subdomains included); website_url
 *  is any https host. OpenTable has one host per country: opentable.*. */
const CHANNEL_HOSTS: Partial<Record<UrlField, RegExp>> = {
  instagram_url: /(^|\.)instagram\.com$/,
  facebook_url: /(^|\.)(facebook\.com|fb\.com)$/,
  whatsapp_url: /^(wa\.me|api\.whatsapp\.com|(www\.)?whatsapp\.com)$/,
  opentable_url: /(^|\.)opentable\.[a-z.]+$/,
  uber_eats_url: /(^|\.)ubereats\.com$/,
};

export function isUrl(v: unknown): v is string {
  if (typeof v !== "string" || v.length > MAX_URL_LEN) return false;
  try {
    const u = new URL(v);
    // Require https — http:// breaks mixed-content guards in the browser.
    return u.protocol === "https:";
  } catch {
    return false;
  }
}

/** Whether `v` is an https URL on the host its channel field allows. */
export function isChannelUrl(field: UrlField, v: unknown): v is string {
  if (!isUrl(v)) return false;
  const allowed = CHANNEL_HOSTS[field];
  return !allowed || allowed.test(new URL(v).hostname.toLowerCase());
}
