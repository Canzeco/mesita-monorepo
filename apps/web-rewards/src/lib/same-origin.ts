// Did this POST come from this site's own page? The browser's Sec-Fetch-Site
// decides. A browser that sends none passes when its Origin, else its Referer,
// is this origin; nothing at all is refused.
export function isSameOriginRequest(headers: Headers, origin: string): boolean {
  const site = headers.get("sec-fetch-site");
  if (site) return site === "same-origin" || site === "none";
  const from = headers.get("origin") ?? headers.get("referer");
  if (!from) return false;
  try {
    return new URL(from).origin === origin;
  } catch {
    return false;
  }
}
