// THE TWO ASSOCIATION FILES (MESITA-6557). iOS and Android open an
// https://mesita.ai link in the phone app, when it is installed, only if this
// site says the app may: Apple reads /.well-known/apple-app-site-association,
// Android /.well-known/assetlinks.json. Both are built here from two public,
// non-secret env values, the Apple Team ID and the Android signing
// certificate's SHA-256 fingerprint (a comma-separated list, for the upload
// key and Play's app-signing key). Either one unset or malformed: its file is
// null and the route answers 404, so nothing wrong is ever published.
// Mesita Wallet (MESITA-8190) takes one address, the QR a place prints; its
// Android fingerprints are a value of their own, and without them Android's
// file names Mesita alone.
//
// The app is the store app, com.mesita.consumer (apps/mobile app.config.ts,
// preview and production). Three kinds of address open it, the same ones
// app.config.ts lists for Android: a place page, a gift (MESITA-6907) and a
// ticket. Apple caches the file for a day or more, so
// the list holds stable prefixes.

const APP_ID = "com.mesita.consumer";

/** The addresses the app takes, as Apple's components and Android's
 *  pathPattern prefixes (apps/mobile app.config.ts APP_LINK_PATHS). */
const APP_LINK_PATHS = ["/place/*", "/g/*", "/me/tickets", "/me/tickets/*"] as const;

/** Mesita Wallet (its id keeps the old word) and the printed QR's address. */
const WALLET_ID = "com.mesita.mini";
const WALLET_LINK_PATHS = ["/w/*"] as const;

const TEAM_ID = /^[A-Z0-9]{10}$/;
const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

/** apple-app-site-association for a Team ID, or null when it is not one. */
export function appleAppSiteAssociation(teamId: string | undefined): object | null {
  const team = teamId?.trim() ?? "";
  if (!TEAM_ID.test(team)) return null;
  return {
    applinks: {
      details: [
        { appIDs: [`${team}.${APP_ID}`], components: APP_LINK_PATHS.map((path) => ({ "/": path })) },
        { appIDs: [`${team}.${WALLET_ID}`], components: WALLET_LINK_PATHS.map((path) => ({ "/": path })) },
      ],
    },
  };
}

/** The fingerprints of an env value, or null when there is none or any is
 *  not one. */
function fingerprintList(value: string | undefined): string[] | null {
  const list = (value ?? "")
    .split(",")
    .map((f) => f.trim().toUpperCase())
    .filter(Boolean);
  return list.length > 0 && list.every((f) => FINGERPRINT.test(f)) ? list : null;
}

const statement = (packageName: string, list: string[]) => ({
  relation: ["delegate_permission/common.handle_all_urls"],
  target: { namespace: "android_app", package_name: packageName, sha256_cert_fingerprints: list },
});

/** assetlinks.json: one statement per app whose fingerprints are set, or null
 *  when neither's are. */
export function assetLinks(app: string | undefined, wallet: string | undefined): object[] | null {
  const mesita = fingerprintList(app);
  const mesitaWallet = fingerprintList(wallet);
  const file = [...(mesita ? [statement(APP_ID, mesita)] : []), ...(mesitaWallet ? [statement(WALLET_ID, mesitaWallet)] : [])];
  return file.length > 0 ? file : null;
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
