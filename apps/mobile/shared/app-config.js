// THE ONE EXPO CONFIG OF BOTH STORE APPS (docs/mobile-app/two-apps.md,
// MESITA-6832, MESITA-6935). Mesita (consumer/) and Mesita Business
// (business/) are two packages; each one's app.config.ts names what is its
// own (ids, names, schemes, EAS project) and passes it here. Every other line
// below is shared. Plain JavaScript: Expo loads it from outside the app's
// folder, where it compiles no TypeScript. Paths are the app folder's: its own icon and route tree,
// the shared fonts, splash and plugins one folder up.

/** @typedef {{ name: string, id: string, scheme: string }} Variant */
/** @typedef {Record<"development" | "preview" | "production", Variant>} Variants */
/**
 * What is one app's own, from its app.config.ts.
 * @typedef {object} OwnConfig
 * @property {"consumer" | "business"} app
 * @property {string} slug The slug its EAS project was created with.
 * @property {string} projectId Its EAS project id; empty until the project exists (an EAS build stops).
 * @property {Variants} variants Three variants. The development client installs beside the store app,
 *   so it alone has its own id and a "Dev" name; preview and production are the same app on different
 *   update channels (MESITA-6837).
 * @property {Record<keyof Variants, string>} otherSchemes The other app's scheme in each variant: one
 *   app's card for the other opens it when it is installed (shared/src/lib/other-app.ts).
 */

/**
 * @param {OwnConfig} own
 * @returns {import("expo/config").ExpoConfig}
 */
function appConfig(own) {
  const business = own.app === "business";
  const name = process.env.APP_VARIANT ?? "development";
  if (!(name in own.variants)) {
    throw new Error(`APP_VARIANT "${name}" is not one of ${Object.keys(own.variants).join(", ")}`);
  }
  const variant = own.variants[/** @type {keyof Variants} */ (name)];
  const otherScheme = own.otherSchemes[/** @type {keyof Variants} */ (name)];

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

  // Apple Pay's merchant id (MESITA-5842), the same name shared/src/lib/env.ts reads.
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

  /** @type {import("expo/config").ExpoConfig} */
  const config = {
    name: variant.name,
    // The slug each EAS project was created with.
    slug: own.slug,
    owner: "canzeco",
    version: "2.0.0",
    platforms: ["ios", "android"],
    orientation: "portrait",
    userInterfaceStyle: "light",
    scheme: variant.scheme,
    icon: "./assets/icon.png",
    runtimeVersion: { policy: "fingerprint" },
    ...(own.projectId ? { updates: { url: `https://u.expo.dev/${own.projectId}` } } : {}),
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
        // language from the app's ./locales (below), not only the English above.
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
        // The brand pink for Mesita, the console's wine for Mesita Business: brand.json phoneIcons.
        backgroundColor: business ? "#940543" : "#fb2b7b",
        foregroundImage: "../shared/assets/android-foreground.png",
        monochromeImage: "../shared/assets/android-foreground.png",
      },
    },
    plugins: [
      // Each app's own route tree, src/app in its own folder (docs/mobile-app/two-apps.md).
      ["expo-router", { root: "./src/app" }],
      ["expo-splash-screen", { backgroundColor: "#ffffff", image: "../shared/assets/splash.png", imageWidth: 160 }],
      [
        "expo-font",
        {
          ios: {
            fonts: [
              "../shared/assets/fonts/Inter_400Regular.ttf",
              "../shared/assets/fonts/Inter_700Bold.ttf",
              "../shared/assets/fonts/Inter_600SemiBold.ttf",
              "../shared/assets/fonts/Outfit_700Bold.ttf",
            ],
          },
          android: {
            fonts: [
              {
                fontFamily: "Inter",
                fontDefinitions: [
                  { path: "../shared/assets/fonts/Inter_400Regular.ttf", weight: 400 },
                  { path: "../shared/assets/fonts/Inter_600SemiBold.ttf", weight: 600 },
                  { path: "../shared/assets/fonts/Inter_700Bold.ttf", weight: 700 },
                ],
              },
              {
                fontFamily: "Outfit",
                fontDefinitions: [{ path: "../shared/assets/fonts/Outfit_700Bold.ttf", weight: 700 }],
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
      "../shared/plugins/with-stripe-release-lint.js",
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
    extra: { app: own.app, variant: name, otherScheme, ...(own.projectId ? { eas: { projectId: own.projectId } } : {}) },
  };

  return config;
}

module.exports = { appConfig };
