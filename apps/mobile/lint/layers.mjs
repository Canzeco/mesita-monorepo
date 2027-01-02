// The layer rule (docs/mobile-app/code-organisation.md):
//
//   app  →  features  →  components · theme · lib · generated
//
// Three route trees, one per store app (docs/mobile-app/two-apps.md):
// consumer/src/app is Mesita's, business/src/app Mesita Business's, wallet/src/app
// Mesita Wallet's. The guest apps' never import features/business (business/src/features/business); each is a
// route layer like the other, and shared/src imports neither. A route Mesita and
// Mesita Wallet both have is written once in shared/src/routes (MESITA-8069), a
// route layer too: each app's file under src/app only names it.
//
// Every zone below is generated from FEATURES, the one ordered list: a feature
// imports only features above it, and only through their index.ts.
// `layers(layout)` takes the folders (APP_LAYOUT), so lint/check-fixture.mjs
// holds the deliberately wrong fixture to the very same rules.

const FEATURES = [
  "auth",
  "identity",
  "place",
  "discovery",
  // Above reservations: Reserve shows the button that turns them on.
  "notifications",
  "reservations",
  "ask",
  "offers",
  "wallet",
  "pay",
  "tickets",
  "social",
  "settings",
  // The Business side (docs/mobile-app/business-side.md, MESITA-6338): last, so no guest feature may
  // import it; it imports only the shared features above it.
  "business",
];

/** Where each layer lives. The app runs on three folders (docs/mobile-app/two-apps.md):
 *  shared/src (features, components, lib, generated, theme), each app's own
 *  route tree (consumer/src/app, business/src/app, wallet/src/app) and Business's feature,
 *  business/src/features/business. lint/check-fixture.mjs points every one
 *  into its fixture. */
const APP_LAYOUT = {
  shared: "./shared/src",
  routes: { consumer: "./consumer/src/app", business: "./business/src/app", wallet: "./wallet/src/app" },
  /** The routes Mesita and Mesita Wallet both have. */
  sharedRoutes: "./shared/src/routes",
  business: "./business/src/features/business",
};

function zones({ shared: src, routes, sharedRoutes, business }) {
  const at = (path) => `${src}/${path}`;
  const feature = (name) => (name === "business" ? business : at(`features/${name}`));
  const APPS = Object.values(routes);
  const ROUTES = [...APPS, sharedRoutes];
  const out = [
    ...ROUTES.flatMap((dir) =>
      FEATURES.map((name) => ({
        target: dir,
        from: feature(name),
        except: ["./screens", "./index.ts"],
        message: `A route imports @/features/${name}/screens/… or @/features/${name}, nothing else of a feature.`,
      })),
    ),
    ...ROUTES.filter((dir) => dir !== routes.business).map((target) => ({
      target,
      from: business,
      message: "A guest app's routes never import Business: its pages are the Mesita Business app's (business/, docs/mobile-app/two-apps.md).",
    })),
    ...ROUTES.flatMap((target) =>
      APPS.filter((from) => from !== target).map((from) => ({ target, from, message: "One app's routes never import another's: a route both guest apps have is written once in shared/src/routes." })),
    ),
    {
      target: routes.business,
      from: sharedRoutes,
      message: "shared/src/routes holds the guest apps' routes: Mesita Business has its own.",
    },
    ...ROUTES.map((from) => ({
      target: at("components"),
      from,
      message: "components may import only components, theme and the catalog's useT: pass the data in as props.",
    })),
    {
      target: at("components"),
      from: src,
      except: ["./components", "./theme.ts", "./lib/i18n/useT.ts"],
      message: "components may import only components, theme and the catalog's useT: pass the data in as props.",
    },
    {
      target: at("theme.ts"),
      from: src,
      except: ["./generated/brand.ts", "./generated/design-system.ts"],
      message: "theme.ts may import only generated/brand.ts and generated/design-system.ts.",
    },
    ...["lib", "generated"].flatMap((target) =>
      [...ROUTES, at("features"), business, at("components")].map((from) => ({
        target: at(target),
        from,
        message: `${target} may not import ${from}: a feature listens to lib instead (onRefusal in lib/edge.ts).`,
      })),
    ),
  ];
  FEATURES.forEach((name, i) => {
    ROUTES.forEach((dir) =>
      out.push({
        target: feature(name),
        from: dir,
        message: `features/${name} may not import ${dir}: routes import features, never the reverse.`,
      }),
    );
    FEATURES.forEach((other, j) => {
      if (i === j) return;
      out.push(
        j > i
          ? {
              target: feature(name),
              from: feature(other),
              message: `features/${name} may not import features/${other}: it comes later in FEATURES (lint/layers.mjs). Move the shared rule up, or the screen down.`,
            }
          : {
              target: feature(name),
              from: feature(other),
              except: ["./index.ts"],
              message: `features/${name} may not import inside features/${other}: import from @/features/${other}.`,
            },
      );
    });
  });
  return out;
}

const COLOR = "/^(#[0-9a-fA-F]{3,8}|(rgb|hsl|hwb|lab|lch|oklab|oklch)a?\\(.*)$/";
const COLOR_MESSAGE = "A color literal lives only in the design system (shared/src/generated/design-system.ts, read by shared/src/theme.ts): use a token from @/theme.";
const SIZE_MESSAGE = "A raw font size lives only in shared/src/theme.ts: spread a type role from @/theme.";
const TOKENS = [
  { selector: `Literal[value=${COLOR}]`, message: COLOR_MESSAGE },
  { selector: `TemplateElement[value.raw=${COLOR}]`, message: COLOR_MESSAGE },
  { selector: "Property[key.name=/[cC]olor$/] > Literal[value=/^(?!transparent$)[a-z]+$/]", message: COLOR_MESSAGE },
  { selector: "JSXAttribute[name.name=/[cC]olor$/] > Literal[value=/^(?!transparent$)[a-z]+$/]", message: COLOR_MESSAGE },
  { selector: "Property[key.name=/^(fontSize|lineHeight)$/] > Literal", message: SIZE_MESSAGE },
];

// THE STATUS BAR (MESITA-5540). A Modal that is not `transparent` covers the
// whole screen, the clock and the battery included; three of them drew their
// title behind the clock. components/sheet.tsx pads it once, for all of them.
const SHEET = "components/sheet.tsx";
const FULL_MODAL = {
  selector: "JSXOpeningElement[name.name='Modal']:not(:has(JSXAttribute[name.name='transparent']))",
  message:
    "A full-screen Modal starts behind the status bar: use <Sheet> from @/components/sheet, which pads it. A card over the dimmed screen says `transparent`.",
};

// EVERY ROUTE CATCHES ITS OWN CRASH (MESITA-5997). Each route file and each
// _layout.tsx under app/ exports RouteError as its ErrorBoundary, so a render
// error shows that screen's error state and is reported, while the tab bar
// and the screens around it keep working. Expo Router's own + files are not
// screens. An app's file that names a route of shared/src/routes passes on
// that one's.
const ROUTE_ERROR = {
  selector:
    "Program:not(:has(ExportSpecifier[local.name='RouteError'][exported.name='ErrorBoundary'])):not(:has(ExportNamedDeclaration[source.value=/^@\\u002froutes\\u002f/] > ExportSpecifier[local.name='ErrorBoundary'][exported.name='ErrorBoundary']))",
  message:
    'Every route and layout catches its own crash: add `export { RouteError as ErrorBoundary } from "@/features/auth";`.',
};

// THE EF NAME IS THE ACL, ON THE PHONE TOO (docs/mobile-app/business-side.md, MESITA-6338). The app
// has two sides: a `business-*` door is called only from features/business,
// and features/business never calls a `consumer-*` one. The rule reads a
// whole Edge Function name in a string, so `business-${string}`, the type in
// lib/edge.ts, is not one.
const EF = (caller) => `/^${caller}-[a-z0-9]+(-[a-z0-9]+)*$/`;
const NOT_BUSINESS = {
  selector: `Literal[value=${EF("business")}]`,
  message: "A business-* Edge Function is called only from business/src/features/business (docs/mobile-app/business-side.md).",
};
const NOT_CONSUMER = {
  selector: `Literal[value=${EF("consumer")}]`,
  message: "The Business side calls business-* Edge Functions only, never a consumer-* one (docs/mobile-app/business-side.md).",
};

/** The flat-config entries that enforce the layer rule on `layout` (APP_LAYOUT). */
export function layers(layout = APP_LAYOUT) {
  const { shared: src, routes, sharedRoutes, business } = layout;
  const ROUTES = [...Object.values(routes), sharedRoutes];
  const feature = (name) => (name === "business" ? business : `${src}/features/${name}`);
  const files = (dir) => [`${dir}/*.ts`, `${dir}/*.tsx`, `${dir}/**/*.ts`, `${dir}/**/*.tsx`];
  const all = [...files(src), ...ROUTES.flatMap(files), ...files(business)];
  return [
    {
      files: all,
      // No eslint-disable: a layer rule has no exceptions.
      linterOptions: { noInlineConfig: true },
      rules: {
        "import/no-restricted-paths": ["error", { zones: zones(layout) }],
        "import/no-cycle": ["error", { ignoreExternal: true }],
        "import/no-unresolved": "error",
      },
    },
    // Links out go through openExternal, which says so when nothing opens them
    // (docs/mobile-app/screen-states.md). The exempt files say it themselves.
    {
      files: all,
      ignores: ["lib/open-external.ts", "lib/other-app.ts", "features/auth/screens/update-screen.tsx", "features/reservations/screens/keep-in-calendar.tsx"].map((f) => `${src}/${f}`),
      rules: { "no-restricted-properties": ["error", { object: "Linking", property: "openURL", message: "Open a link with openExternal from @/lib/open-external: it says so when nothing on the phone can open it." }] },
    },
    {
      files: all,
      ignores: [`${src}/theme.ts`, `${src}/${SHEET}`, ...files(business)],
      rules: { "no-restricted-syntax": ["error", ...TOKENS, FULL_MODAL, NOT_BUSINESS] },
    },
    // The Business side: the same, the other way round.
    { files: files(business), rules: { "no-restricted-syntax": ["error", ...TOKENS, FULL_MODAL, NOT_CONSUMER] } },
    // The one file that writes a full-screen Modal: it pads the status bar.
    { files: [`${src}/${SHEET}`], rules: { "no-restricted-syntax": ["error", ...TOKENS, NOT_BUSINESS] } },
    // A route or a layout: the same syntax rules, and its ErrorBoundary.
    ...ROUTES.map((dir) => ({
      files: [`${dir}/*.tsx`, `${dir}/**/*.tsx`],
      ignores: [`${dir}/**/+*`, `${dir}/+*`],
      rules: { "no-restricted-syntax": ["error", ...TOKENS, FULL_MODAL, ROUTE_ERROR, NOT_BUSINESS] },
    })),
    // The caller's own test calls one door of each kind.
    { files: [`${src}/lib/edge.test.ts`], rules: { "no-restricted-syntax": ["error", ...TOKENS, FULL_MODAL] } },
    // Another feature, only through its index.ts (the alias form; the zones
    // above hold the relative form).
    ...FEATURES.map((name) => ({
      files: files(feature(name)),
      ignores: [`${feature(name)}/index.ts`],
      rules: {
        "no-restricted-imports": ["error", { patterns: otherFeatures(name) }],
      },
    })),
    ...FEATURES.map((name) => ({
      files: [`${feature(name)}/index.ts`],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              ...otherFeatures(name),
              {
                regex: "(^|/)screens(/|$)",
                message: `features/${name}/index.ts never exports screens: routes import them from screens/.`,
              },
            ],
          },
        ],
      },
    })),
    ...ROUTES.map((dir) => ({
      // A route file reads params and renders one screen. Layouts and Expo
      // Router's own + files may also import chrome and providers.
      files: files(dir),
      ignores: [`${dir}/**/_layout.tsx`, `${dir}/_layout.tsx`, `${dir}/**/+*`, `${dir}/+*`],
      rules: {
        "no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                regex: "^(@|(\\.\\./)+)/?(components|lib|generated)(/|$)",
                message:
                  "A route renders one screen from a feature: components and lib belong in that screen, or in a layout.",
              },
            ],
          },
        ],
      },
    })),
  ];
}

function otherFeatures(name) {
  return FEATURES.filter((other) => other !== name).map((other) => ({
    group: [`@/features/${other}/*`],
    message: `features/${name} may not import inside features/${other}: import from @/features/${other}.`,
  }));
}
