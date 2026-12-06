// Did this request come from the Business app itself (MESITA-6035)? Sign-out
// is a GET the app's own redirects use (post-signin, the console wall), so it
// cannot be POST-only; instead a request another site started is refused.
//
// The browser's Sec-Fetch-Site decides: `same-origin` (our own page or
// redirect) or `none` (typed, a bookmark) pass. A browser that sends no
// Sec-Fetch-Site passes when its Origin, else its Referer, is this origin.
// Nothing at all is refused: the caller asks for a click instead.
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
