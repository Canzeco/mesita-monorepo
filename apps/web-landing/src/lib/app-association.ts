// THE TWO ASSOCIATION FILES (MESITA-6557). iOS and Android open an
// https://mesita.ai link in the phone app, when it is installed, only if this
// site says the app may: Apple reads /.well-known/apple-app-site-association,
// Android /.well-known/assetlinks.json. Both are built here from two public,
// non-secret env values, the Apple Team ID and the Android signing
// certificate's SHA-256 fingerprint (a comma-separated list, for the upload
// key and Play's app-signing key). Either one unset or malformed: its file is
// null and the route answers 404, so nothing wrong is ever published.
//
// The app is the store app, com.mesita.consumer (apps/mobile app.config.ts,
// preview and production). Four kinds of address open it, the same ones
// app.config.ts lists for Android: a place page, a gift (MESITA-6907), a
// ticket, Me › Referrals. A referral link, /r/<CODE>, is not one: it opens
// the web (decided, MESITA-6907). Apple caches the file for a day or more, so
// the list holds stable prefixes.

const APP_ID = "com.mesita.consumer";

/** The addresses the app takes, as Apple's components and Android's
 *  pathPattern prefixes (apps/mobile app.config.ts APP_LINK_PATHS). */
export const APP_LINK_PATHS = ["/place/*", "/g/*", "/me/tickets", "/me/tickets/*", "/me/partners", "/me/referrals"] as const;

const TEAM_ID = /^[A-Z0-9]{10}$/;
const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

/** apple-app-site-association for a Team ID, or null when it is not one. */
export function appleAppSiteAssociation(teamId: string | undefined): object | null {
  const team = teamId?.trim() ?? "";
  if (!TEAM_ID.test(team)) return null;
  return {
    applinks: {
      details: [{ appIDs: [`${team}.${APP_ID}`], components: APP_LINK_PATHS.map((path) => ({ "/": path })) }],
    },
  };
}

/** assetlinks.json for the fingerprints, or null when any is not one. */
export function assetLinks(fingerprints: string | undefined): object[] | null {
  const list = (fingerprints ?? "")
    .split(",")
    .map((f) => f.trim().toUpperCase())
    .filter(Boolean);
  if (list.length === 0 || !list.every((f) => FINGERPRINT.test(f))) return null;
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: { namespace: "android_app", package_name: APP_ID, sha256_cert_fingerprints: list },
    },
  ];
}

/** The file as JSON (no redirect, application/json, as both platforms
 *  require), or a plain 404. */
export function associationResponse(body: object | null): Response {
  if (!body) {
    return new Response("Not found", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" },
  });
}
