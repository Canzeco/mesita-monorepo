/** The host of the page a hosted https flow (Stripe) returns to. */
export const WEB_RETURN_HOST = "landing.mesita.ai";

/** The https address that bounces back into the app at `appPath` (the page redirects to mesita://<path>). */
export function webReturnUrl(appPath: string): string {
  return `https://${WEB_RETURN_HOST}/app/return?to=${encodeURIComponent(appPath)}`;
}
