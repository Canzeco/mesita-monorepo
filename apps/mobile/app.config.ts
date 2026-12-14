import type { ExpoConfig } from "expo/config";

// TWO STORE APPS FROM ONE PACKAGE (docs/mobile-app/two-apps.md, MESITA-6832):
// Mesita, the guest's app, and Mesita Business, a place's. `APP` picks which
// (consumer unless it says business); each has its own expo-router root, so
// neither bundle carries the other's screens, its own name, ids, scheme and
// EAS project. Every other line below is shared.
const APP = process.env.APP ?? "consumer";
if (APP !== "consumer" && APP !== "business") throw new Error(`APP "${APP}" is not consumer or business`);
const business = APP === "business";

// Three variants of each app. The development client installs beside the
// store app, so it alone has its own id and a "Dev" name; preview and
// production are the same app on different update channels, named exactly
// "Mesita" and "Mesita Business" (Pato, 2026-12-14, MESITA-6837).
const VARIANTS = business
  ? {
      development: { name: "Mesita Business Dev", id: "com.mesita.business.dev", scheme: "mesita-business-dev" },
      preview: { name: "Mesita Business", id: "com.mesita.business", scheme: "mesita-business" },
      production: { name: "Mesita Business", id: "com.mesita.business", scheme: "mesita-business" },
    }
  : {
      development: { name: "Mesita Dev", id: "com.mesita.consumer.dev", scheme: "mesita-dev" },
      preview: { name: "Mesita", id: "com.mesita.consumer", scheme: "mesita" },
      production: { name: "Mesita", id: "com.mesita.consumer", scheme: "mesita" },
    };

const name = process.env.APP_VARIANT ?? "development";
if (!(name in VARIANTS)) {
  throw new Error(`APP_VARIANT "${name}" is not one of ${Object.keys(VARIANTS).join(", ")}`);
}
const variant = VARIANTS[name as keyof typeof VARIANTS];
// The other app's scheme in the same variant: Me's Mesita Business card and
// Business's Mesita app row open it when it is installed (src/lib/other-app.ts).
const otherScheme = business
  ? { development: "mesita-dev", preview: "mesita", production: "mesita" }[name as keyof typeof VARIANTS]
  : { development: "mesita-business-dev", preview: "mesita-business", production: "mesita-business" }[name as keyof typeof VARIANTS];

// Public Google Maps keys (MESITA-4944). One key serves both platforms: Expo's
// EXPO_PUBLIC_GMP_KEY, Google Cloud's EXPO_GMP_KEY (MESITA-5415); a
// per-platform key, if one is ever set, wins. Without any the map is blank.
const gmpKey = process.env.EXPO_PUBLIC_GMP_KEY?.trim();
const iosMapsKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_IOS_KEY?.trim() || gmpKey;
const androidMapsKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_KEY?.trim() || gmpKey;

// A preview (TestFlight, internal, simulator) or store build on EAS stops on a
// missing key instead of shipping a blank map or an app that reports nothing.
// The keys live in the EAS environment of the profile (eas.json
// `environment`); a local run, an export and an update never stop here.
if (process.env.EAS_BUILD === "true" && name !== "development") {
  const missing = [
    !iosMapsKey && "EXPO_PUBLIC_GMP_KEY (or EXPO_PUBLIC_GOOGLE_MAPS_IOS_KEY)",
    !androidMapsKey && "EXPO_PUBLIC_GMP_KEY (or EXPO_PUBLIC_GOOGLE_MAPS_ANDROID_KEY)",
    name === "production" && !process.env.EXPO_PUBLIC_SENTRY_DSN?.trim() && "EXPO_PUBLIC_SENTRY_DSN",
  ].filter(Boolean);
  if (missing.length) {
    throw new Error(`The ${name} build needs ${[...new Set(missing)].join(", ")} in its EAS environment.`);
  }
}

const mapsKeys = {
  iosGoogleMapsApiKey: iosMapsKey || "unset",
  androidGoogleMapsApiKey: androidMapsKey || "unset",
};

// Apple Pay's merchant id (MESITA-5842), the same name src/lib/env.ts reads.
// Empty until Pato creates it and its Stripe certificate (MESITA-5914): then
// the build carries the Apple Pay entitlement and the app offers Apple Pay.
const appleMerchantId = process.env.EXPO_PUBLIC_APPLE_MERCHANT_ID?.trim() ?? "";

// APP LINKS (MESITA-6557): an https://mesita.ai link to a place, a gift
// (MESITA-6907), a ticket or Me › Referrals opens this app when it is
// installed. The same prefixes as the site's association files
// (apps/web-landing lib/app-association.ts APP_LINK_PATHS), which mesita.ai
// serves since MESITA-6907. A referral link, /r/<CODE>, stays out: it opens
// the web (decided). The store app only: the development client has its own
// id, which the files do not name. Takes effect in the next native build.
//
// iOS does not declare them yet (MESITA-6761, MESITA-6907). Associated
// Domains is a capability the provisioning profile must carry, and the one
// EAS holds was made before the app ever asked for it; EAS renews a profile
// only while signed in to Apple, and a build run with --non-interactive is
// not. Declared here before that, every iOS build fails at signing. So the
// line `associatedDomains: ["applinks:mesita.ai"]` goes into `ios` (when
// `appLinks`) in the same change as the one iOS build Pato signs in to Apple
// for (docs/mobile-app/routing.md, "App links").
const APP_LINK_HOST = "mesita.ai";
const APP_LINK_PATHS = ["/place/", "/g/", "/me/tickets", "/me/partners", "/me/referrals"];
const appLinks = !business && name !== "development";

// Each app is its own EAS project. Mesita Business's id is written here once
// Pato runs `APP=business eas init` (MESITA-6832); until then the business
// app runs locally and exports, and an EAS build of it stops with Expo's own
// "project not configured" message.
const CONSUMER_PROJECT_ID = "e1be2458-e8f7-4626-9828-51eee49bc592";
const BUSINESS_PROJECT_ID = "";
const PROJECT_ID = business ? BUSINESS_PROJECT_ID : CONSUMER_PROJECT_ID;

const config: ExpoConfig = {
  name: variant.name,
  // The slug each EAS project was created with.
  slug: business ? "mesita-business" : "mesita-mobile-consumer",
  owner: "canzeco",
  version: "2.0.0",
  platforms: ["ios", "android"],
  orientation: "portrait",
  userInterfaceStyle: "light",
  scheme: variant.scheme,
  icon: business ? "./assets/business/icon.png" : "./assets/icon.png",
  runtimeVersion: { policy: "fingerprint" },
  ...(PROJECT_ID ? { updates: { url: `https://u.expo.dev/${PROJECT_ID}` } } : {}),
  ios: {
    bundleIdentifier: variant.id,
    supportsTablet: false,
    // Continue with Apple (MESITA-5405): the Sign in with Apple capability.
    // Mesita Business signs in with Google only (docs/mobile-app/two-apps.md).
    usesAppleSignIn: !business,
    // Each screen says its own status bar (statusBarStyle): the photo's is light.
    // Stripe's card scanner links the camera API, so App Store Connect rejects
    // the upload (ITMS-90683) without a camera purpose string (MESITA-5035).
    // MESITA-5382: the Me hub's avatar picker reuses the same camera and adds
    // the photo library (expo-image-picker's own plugin, below).
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      UIViewControllerBasedStatusBarAppearance: true,
      NSCameraUsageDescription: business
        ? "Mesita Business uses the camera to take photos of your place."
        : "Mesita uses the camera to scan a payment card or take your profile photo.",
      // MESITA-5833: the system's permission prompts follow the phone's
      // language from ./locales (below), not only the English above.
      CFBundleAllowMixedLocalizations: true,
    },
  },
  // MESITA-5833: the camera, location and photo-library purpose strings in
  // Spanish (every Spanish phone, es-MX's words) and Brazilian Portuguese;
  // English stays the strings above and in the plugins. Android's own
  // permission dialogs carry no app text.
  // Mesita Business keeps the English strings: its pages are English first.
  ...(business ? {} : { locales: { es: "./locales/es.json", "pt-BR": "./locales/pt-BR.json" } }),
  android: {
    package: variant.id,
    ...(appLinks
      ? {
          intentFilters: [
            {
              action: "VIEW",
              autoVerify: true,
              data: APP_LINK_PATHS.map((pathPrefix) => ({ scheme: "https", host: APP_LINK_HOST, pathPrefix })),
              category: ["BROWSABLE", "DEFAULT"],
            },
          ],
        }
      : {}),
    adaptiveIcon: {
      // The brand pink for Mesita, the console's wine for Mesita Business.
      backgroundColor: business ? "#940543" : "#fb2b7b",
      foregroundImage: "./assets/android-foreground.png",
      monochromeImage: "./assets/android-foreground.png",
    },
  },
  plugins: [
    // Each app's own route tree (docs/mobile-app/two-apps.md).
    ["expo-router", { root: business ? "./src/app-business" : "./src/app" }],
    ["expo-splash-screen", { backgroundColor: "#ffffff", image: "./assets/splash.png", imageWidth: 160 }],
    [
      "expo-font",
      {
        ios: {
          fonts: [
            "./assets/fonts/Inter_400Regular.ttf",
            "./assets/fonts/Inter_700Bold.ttf",
            "./assets/fonts/Inter_600SemiBold.ttf",
            "./assets/fonts/Outfit_700Bold.ttf",
          ],
        },
        android: {
          fonts: [
            {
              fontFamily: "Inter",
              fontDefinitions: [
                { path: "./assets/fonts/Inter_400Regular.ttf", weight: 400 },
                { path: "./assets/fonts/Inter_600SemiBold.ttf", weight: 600 },
                { path: "./assets/fonts/Inter_700Bold.ttf", weight: 700 },
              ],
            },
            {
              fontFamily: "Outfit",
              fontDefinitions: [{ path: "./assets/fonts/Outfit_700Bold.ttf", weight: 700 }],
            },
          ],
        },
      },
    ],
    // Stripe's iOS SDK and Google Maps share one binary: dynamic frameworks.
    // On Android, the code shrinker stops on the classes of a Stripe feature
    // Mesita does not use (Issuing push provisioning), which are not installed.
    [
      "expo-build-properties",
      {
        ios: { useFrameworks: "dynamic" },
        android: { extraProguardRules: "-dontwarn com.stripe.android.pushProvisioning.**" },
      },
    ],
    // Apple Pay's merchant id from configuration (above); Google Pay is on.
    ["@stripe/stripe-react-native", { merchantIdentifier: appleMerchantId ? [appleMerchantId] : [], enableGooglePay: true }],
    "./plugins/with-stripe-release-lint.js",
    "expo-notifications",
    "expo-secure-store",
    "expo-sqlite",
    "expo-localization",
    "expo-web-browser",
    ...(business ? [] : ["expo-apple-authentication"]),
    [
      "expo-location",
      {
        locationWhenInUsePermission: business
          ? "Mesita Business uses your location to find your place."
          : "Mesita uses your location to show the places near you.",
      },
    ],
    // MESITA-5382: the Me hub's avatar picker. cameraPermission is left to
    // the camera string above (Stripe's own plugin isn't used, so nothing
    // else sets it).
    [
      "expo-image-picker",
      {
        photosPermission: business
          ? "Mesita Business uses your photos to add pictures of your place."
          : "Mesita uses your photos to set your profile picture.",
      },
    ],
    // Source maps are uploaded by the pipeline (1d), which holds the token.
    ["@sentry/react-native/expo", { organization: "canzeco", project: "mesita-mobile" }],
    ["react-native-maps", mapsKeys],
  ],
  experiments: { typedRoutes: true, reactCompiler: true },
  extra: { app: APP, variant: name, otherScheme, ...(PROJECT_ID ? { eas: { projectId: PROJECT_ID } } : {}) },
};

export default config;
