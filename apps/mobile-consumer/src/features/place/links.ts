// A PLACE'S LINKS COME FROM PLACE DATA (the web's member-place-actions
// onOpenLink and MapsLeaveModal), so only safe kinds open: tel: and mailto:
// hand off to the phone, http(s) opens, a Google Maps address asks first
// (MESITA-4448), and every other scheme (javascript:, data:, intent:, …)
// does nothing.

/** Google's own hosts: google.com, a country's google.<cc>, google.co.<cc>
 *  or google.com.<cc>, each with or without maps. in front. The suffix is
 *  closed, so a look-alike such as google.evil.com is not Google (MESITA-6052). */
const GOOGLE_HOST = /^(?:maps\.)?google\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/;

/** A Google Maps address: google.<suffix>/maps, maps.google.<suffix>, the
 *  goo.gl links, over http(s). */
export function isGoogleMapsUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "maps.app.goo.gl") return true;
  if (host === "goo.gl") return u.pathname.startsWith("/maps");
  if (!GOOGLE_HOST.test(host)) return false;
  return host.startsWith("maps.") || u.pathname.startsWith("/maps");
}

/** What a tap on a place's link does: hand off, ask before Maps, open, or nothing. */
export type LinkKind = "handoff" | "maps" | "web" | null;

export function linkKind(url: string): LinkKind {
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url.trim())?.[1]?.toLowerCase();
  if (scheme === "tel" || scheme === "mailto") return "handoff";
  if (scheme !== "http" && scheme !== "https") return null;
  return isGoogleMapsUrl(url) ? "maps" : "web";
}
