// THE ONE EXPO CONFIG OF THE THREE STORE APPS (docs/mobile-app/two-apps.md,
// MESITA-6832, MESITA-6935). Mesita (consumer/), Mesita Business
// (business/) and Mesita Wallet (wallet/) are three packages; each one's app.config.ts names what is its
// own (ids, names, schemes, EAS project) and passes it here. Every other line
// below is shared. Plain JavaScript: Expo loads it from outside the app's
// folder, where it compiles no TypeScript. Paths are the app folder's: its own icon and route tree,
// the shared fonts, splash and plugins one folder up.

/** @typedef {{ name: string, id: string, scheme: string }} Variant */
/** @typedef {Record<"development" | "preview" | "production", Variant>} Variants */
/**
 * What is one app's own, from its app.config.ts.
 * @typedef {object} OwnConfig
 * @property {"consumer" | "business" | "wallet"} app
 * @property {string} slug The slug its EAS project was created with.
 * @property {string} projectId Its EAS project id; empty until the project exists (an EAS build stops).
 * @property {Variants} variants Three variants. The development client installs beside the store app,
 *   so it alone has its own id and a "Dev" name; preview and production are the same app on different
 *   update channels (MESITA-6837).
 * @property {Record<keyof Variants, string>} [otherSchemes] The other app's scheme in each variant: one
 *   app's card for the other opens it when it is installed (shared/src/lib/other-app.ts).
 *   Mesita Wallet names none: it never opens or advertises another app (MESITA-8063).
 */

/**
 * What the three apps say or claim differently, one row an app: a new app
 * writes its own row, and an unknown name stops the build here.
 * @typedef {object} AppTraits
 * @property {boolean} appleSignIn Sign in with Apple: the guest apps. Mesita Business signs in with Google only.
 * @property {AppLinks | null} links The https links that open it when it is installed, or null: its own
 *   host, never another app's.
 * @property {boolean} spanishPrompts Its ./locales hold the permission texts in Spanish.
 * @property {string} tile The icon's ground on Android: brand.json phoneIcons.
 * @property {string} camera
 * @property {string} location
 * @property {string} photos
 */
/**
 * The https links that open an app (docs/mobile-app/routing.md, "App links").
 * @typedef {object} AppLinks
 * @property {string} host The one host: its site serves the association files that name the app.
 * @property {string[]} paths The path prefixes, as that site's files list them.
 * @property {boolean} ios Whether the iOS build declares Associated Domains. It can only where the
 *   provisioning profile EAS holds was made with that capability.
 */
/** @type {Record<OwnConfig["app"], AppTraits>} */
const APPS = {
  consumer: {
    appleSignIn: true,
    // APP LINKS (MESITA-6557): an https://mesita.ai link to a place, a gift
    // (MESITA-6907), a ticket or Me › Referrals opens Mesita when it is
    // installed. The same prefixes as the site's association files
    // (apps/web-landing lib/app-association.ts APP_LINK_PATHS), which mesita.ai
    // serves since MESITA-6907. A referral link, /r/<CODE>, stays out: it opens
    // the web (decided).
    //
    // iOS does not declare them yet (MESITA-6761, MESITA-6907). Associated
    // Domains is a capability the provisioning profile must carry, and the one
    // EAS holds was made before the app ever asked for it; EAS renews a profile
    // only while signed in to Apple, and a build run with --non-interactive is
    // not. Declared before that, every iOS build fails at signing. So `ios`
    // turns true in the same change as the one iOS build Pato signs in to Apple
    // for (docs/mobile-app/routing.md, "App links").
    links: { host: "mesita.ai", paths: ["/place/", "/g/", "/me/tickets", "/me/partners", "/me/referrals"], ios: false },
    spanishPrompts: true,
    tile: "#fb2b7b",
    camera: "Mesita uses the camera to read a restaurant's QR, scan a payment card or take your profile photo.",
    location: "Mesita uses your location to show the places near you.",
    photos: "Mesita uses your photos to set your profile picture.",
  },
  business: {
    appleSignIn: false,
    links: null,
    spanishPrompts: false,
    tile: "#940543",
    camera: "Mesita Business uses the camera to take photos of your place.",
    location: "Mesita Business uses your location to find your place.",
    photos: "Mesita Business uses your photos to add pictures of your place.",
  },
  wallet: {
    appleSignIn: true,
    // THE WALLET APP'S OWN HOST (MESITA-8079): rewards.mesita.ai/<place id>, the address
    // of a restaurant's printed QR, which Mesita Wallet reads as Add this card
    // (readWalletLink). Declared from the first signed build, iOS included: an
    // app's first provisioning profile is made with the capability, and adding
    // it later needs a build signed in to Apple (see Mesita's, above). The site
    // does not serve the association files yet, so until it does the QR still
    // opens the web: that waits for the pilot, since it changes what the
    // printed QR opens.
    links: { host: "rewards.mesita.ai", paths: ["/"], ios: true },
    spanishPrompts: true,
    tile: "#1a0708",
    camera: "Mesita Wallet uses the camera to read a restaurant's QR, scan a payment card or take your profile photo.",
    location: "Mesita Wallet uses your location to show how far a restaurant is.",
    photos: "Mesita Wallet uses your photos to set your profile picture.",
  },
};

/**
 * @param {OwnConfig} own
 * @returns {import("expo/config").ExpoConfig}
 */
function appConfig(own) {
  const traits = APPS[own.app];
  if (!traits) {
    throw new Error(`app "${own.app}" is not one of ${Object.keys(APPS).join(", ")}. Fix \`app\` in apps/mobile/<package>/app.config.ts.`);
  }
  const name = process.env.APP_VARIANT ?? "development";
  if (!(name in own.variants)) {
    throw new Error(`APP_VARIANT "${name}" is not one of ${Object.keys(own.variants).join(", ")}`);
  }
  const variant = own.variants[/** @type {keyof Variants} */ (name)];
  const otherScheme = own.otherSchemes?.[/** @type {keyof Variants} */ (name)];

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

  // The store app only: the development client has its own id, which no
  // association file names. Takes effect in the next native build.
  const links = name !== "development" ? traits.links : null;

  // The browser build, asked for by `pnpm export:web` alone (MESITA-8138).
  const web = own.app === "consumer" && process.env.MESITA_WEB === "1";

  /** @type {import("expo/config").ExpoConfig} */
  const config = {
    name: variant.name,
    // The slug each EAS project was created with.
    slug: own.slug,
    owner: "canzeco",
    version: "2.0.0",
    // Web is Mesita's alone (MESITA-8138): the same app in a browser at
    // app.mesita.ai, one page that the router drives. Only `pnpm export:web`
    // asks for it (MESITA_WEB), so a phone build's config, and with it the
    // fingerprint that pairs an update to a build, is what it was.
    platforms: web ? ["ios", "android", "web"] : ["ios", "android"],
    ...(web ? { web: { bundler: "metro", output: "single" } } : {}),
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
      usesAppleSignIn: traits.appleSignIn,
      // Each screen says its own status bar (statusBarStyle): the photo's is light.
      // Stripe's card scanner links the camera API, so App Store Connect rejects
      // the upload (ITMS-90683) without a camera purpose string (MESITA-5035).
      // MESITA-5382: the Me hub's avatar picker reuses the same camera and adds
      // the photo library (expo-image-picker's own plugin, below).
      infoPlist: {
        ITSAppUsesNonExemptEncryption: false,
        UIViewControllerBasedStatusBarAppearance: true,
        NSCameraUsageDescription: traits.camera,
        // MESITA-5833: the system's permission prompts follow the phone's
        // language from the app's ./locales (below), not only the English above.
        CFBundleAllowMixedLocalizations: true,
      },
      ...(links?.ios ? { associatedDomains: [`applinks:${links.host}`] } : {}),
    },
    // MESITA-5833: the camera, location and photo-library purpose strings in
    // Spanish (every Spanish phone, es-MX's words); English stays the strings above and in the plugins. Android's own
    // permission dialogs carry no app text.
    // Mesita Business keeps the English strings: its pages are English first.
    ...(traits.spanishPrompts ? { locales: { es: "./locales/es.json" } } : {}),
    android: {
      package: variant.id,
      ...(links
        ? {
            intentFilters: [
              {
                action: "VIEW",
                autoVerify: true,
                data: links.paths.map((pathPrefix) => ({ scheme: "https", host: links.host, pathPrefix })),
                category: ["BROWSABLE", "DEFAULT"],
              },
            ],
          }
        : {}),
      adaptiveIcon: {
        // The brand pink for Mesita, the console's wine for Mesita Business, ink for Mesita Wallet: brand.json phoneIcons.
        backgroundColor: traits.tile,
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
      ...(traits.appleSignIn ? ["expo-apple-authentication"] : []),
      // Mesita and Mesita Wallet read a restaurant's QR (MESITA-8063, MESITA-8122); they record no sound.
      ...(own.app !== "business" ? [["expo-camera", { cameraPermission: traits.camera, microphonePermission: false, recordAudioAndroid: false }]] : []),
      [
        "expo-location",
        {
          locationWhenInUsePermission: traits.location,
        },
      ],
      // MESITA-5382: the Me hub's avatar picker. cameraPermission is left to
      // the camera string above (Stripe's own plugin isn't used, so nothing
      // else sets it).
      [
        "expo-image-picker",
        {
          photosPermission: traits.photos,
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
