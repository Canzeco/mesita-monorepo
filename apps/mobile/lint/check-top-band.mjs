// THE STATUS BAR, ROUTE BY ROUTE (Pato, 2026-12-04, MESITA-5540: "Apply the
// safe-area inset to the header of every nested page"). Every Stack draws
// components/header.tsx, which pads the status bar. A layout that hides it
// (`headerShown: false`) hands the top of the screen to the route, and the
// route's own top band must pad `useSafeAreaInsets().top` or it sits behind
// the clock and the battery. OWN_TOP_BAND is the one list of those routes,
// each with the file whose top band reads the inset. A layout that hides the
// header of a route not listed here fails `pnpm lint`; so does a listed file
// that stops reading it, and an entry no layout hides the header for.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

/** A route file under consumer/src/app → the file under shared/src whose top band pads the
 *  status bar. Null: the page has no top band at all. */
const OWN_TOP_BAND = {
  // The four tabs wear the dark header (MESITA-8099, MESITA-8122).
  "(tabs)/(home)/index.tsx": "components/mini-header.tsx",
  "(tabs)/buy/index.tsx": "components/mini-header.tsx",
  "(tabs)/pay/index.tsx": "components/mini-header.tsx",
  "pay/places.tsx": "components/mini-header.tsx",
  "scan.tsx": "features/wallet/screens/scan-screen.tsx",
  // Discovery, inside Me: Home and Search draw their own bands under its bar
  // (components/discovery-bar.tsx), and alone while they are tabs.
  "(tabs)/me/discovery/index.tsx": "features/discovery/components/home-header.tsx",
  "(tabs)/me/discovery/search.tsx": "features/discovery/screens/search-screen.tsx",
  "(tabs)/search/index.tsx": "features/discovery/screens/search-screen.tsx",
  // A task's small header (MESITA-6786).
  "pay/code.tsx": "components/task-header.tsx",
  // Tickets, each ticket, and a place's credits and offers (MESITA-6794).
  "tickets/index.tsx": "components/task-header.tsx",
  "wallet/send.tsx": "components/task-header.tsx",
  "wallet/place/[id]/index.tsx": "features/wallet/screens/place-card-screen.tsx",
  "place/[id]/offers.tsx": "components/task-header.tsx",
  "tickets/credit.tsx": "components/task-header.tsx",
  "tickets/visit.tsx": "components/task-header.tsx",
  "tickets/gift.tsx": "components/task-header.tsx",
  "tickets/bid.tsx": "components/task-header.tsx",
  "tickets/referral.tsx": "components/task-header.tsx",
  "tickets/refund.tsx": "components/task-header.tsx",
  "(tabs)/me/index.tsx": "components/mini-header.tsx",
  // Sign in, on the photo.
  "sign-in/index.tsx": "features/auth/components/cover-page.tsx",
  "sign-in/code.tsx": "features/auth/components/cover-page.tsx",
  // A new account's steps, pink to the top (MESITA-8098).
  "onboarding.tsx": "features/identity/screens/onboarding-screen.tsx",
  // The floating windows.
  "categories.tsx": "components/window.tsx",
  "add-card.tsx": "components/window.tsx",
  // A place; the Reserve steps.
  "place/[id]/index.tsx": "features/place/screens/place-screen.tsx",
  "reserve/[placeId].tsx": "components/task-header.tsx",
  // A centred page and a redirect: nothing at the top. A reservation and its
  // reschedule: the task header.
  "update.tsx": null,
  "reservations/index.tsx": null,
  "reservations/[id]/index.tsx": "components/task-header.tsx",
  "reservations/[id]/reschedule.tsx": "components/task-header.tsx",
};

/** The same, for Mesita Business's tree, business/src/app: a band file is
 *  business/src's own, else shared/src's (docs/mobile-app/two-apps.md). */
const BUSINESS_OWN_TOP_BAND = {
  // The Business kit's sample page (MESITA-6350).
  "kit.tsx": "features/business/screens/kit-screen.tsx",
  // Sign in: the wine band pads the status bar.
  "sign-in.tsx": "features/business/screens/sign-in-screen.tsx",
  // A redirect, and the centred pages: nothing at the top.
  "index.tsx": null,
  "update.tsx": null,
  // The frame draws the top bar over every page but the Google step, which
  // pads its own.
  "business/google.tsx": "features/business/screens/google-screen.tsx",
  "business/index.tsx": "components/top-bar.tsx",
  "business/places.tsx": "components/top-bar.tsx",
  "business/add.tsx": "components/top-bar.tsx",
  "business/account.tsx": "components/top-bar.tsx",
  "business/claim/[placeId].tsx": "components/top-bar.tsx",
  "business/join/[id].tsx": "components/top-bar.tsx",
  "business/place/[placeId]/customers.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/views.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/likes.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/visits.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/bills.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/reward-events.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/vouchers.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/bids.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/past-bids.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/gifts.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/card-payments.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/payouts.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/advances.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/profile.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/card.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/premier.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/onboard.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/payments/index.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/payments/[view].tsx": "components/top-bar.tsx",
  "business/place/[placeId]/general.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/team.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/settings/index.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/settings/[view].tsx": "components/top-bar.tsx",
  "business/place/[placeId]/rewards/index.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/rewards/[view].tsx": "components/top-bar.tsx",
  "business/place/[placeId]/bookings.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/admin/index.tsx": "components/top-bar.tsx",
  "business/place/[placeId]/admin/[view].tsx": "components/top-bar.tsx",
  "business/place/[placeId]/index.tsx": "components/top-bar.tsx",
};

/** The same, for Mesita Mini's tree, mini/src/app (MESITA-8063). */
const MINI_OWN_TOP_BAND = {
  // A new account's steps, pink to the top (MESITA-8098).
  "onboarding.tsx": "features/identity/screens/onboarding-screen.tsx",
  // The three pages under Mini's own header, which pads the status bar.
  "(tabs)/(wallet)/index.tsx": "components/mini-header.tsx",
  "(tabs)/buy/index.tsx": "components/mini-header.tsx",
  "(tabs)/pay/index.tsx": "components/mini-header.tsx",
  "(tabs)/me/index.tsx": "components/mini-header.tsx",
  "scan.tsx": "features/wallet/screens/scan-screen.tsx",
  // A place's card (MESITA-8095): its own dark band, with Back.
  "wallet/place/[id]/index.tsx": "features/wallet/screens/place-card-screen.tsx",
  "wallet/place/[id]/visits.tsx": "components/task-header.tsx",
  "place/[id]/add.tsx": "components/task-header.tsx",
  // Mesita's own screens, under the same address.
  ...Object.fromEntries(
    [
      "pay/places.tsx", "pay/code.tsx", "tickets/index.tsx", "wallet/send.tsx",
      "place/[id]/offers.tsx", "tickets/credit.tsx", "tickets/visit.tsx",
      "tickets/gift.tsx", "tickets/refund.tsx", "sign-in/index.tsx", "sign-in/code.tsx",
      "add-card.tsx", "reserve/[placeId].tsx", "update.tsx", "reservations/index.tsx",
      "reservations/[id]/index.tsx", "reservations/[id]/reschedule.tsx",
    ].map((route) => [route, OWN_TOP_BAND[route]]),
  ),
};

const LAYOUT = "_layout.tsx";

/** Every layout under `dir`. */
function layouts(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? layouts(join(dir, entry.name)) : entry.name === LAYOUT ? [join(dir, entry.name)] : [],
  );
}

/** The route files under `dir` that no deeper layout answers for. */
function leaves(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return existsSync(join(path, LAYOUT)) ? [] : leaves(path);
    return /\.tsx?$/.test(entry.name) && entry.name !== LAYOUT && !entry.name.startsWith("+") ? [path] : [];
  });
}

/** The route files a screen name stands for in the layout of `dir`. A folder
 *  with its own layout is a navigator: that layout answers for its screens. */
function screenFiles(dir, name) {
  if (name === "*") return leaves(dir);
  const path = join(dir, name);
  if (existsSync(`${path}.tsx`)) return [`${path}.tsx`];
  if (existsSync(join(path, LAYOUT))) return [];
  return existsSync(path) ? leaves(path) : null;
}

/** The screens a layout hides the header of ("*": all of them), and the
 *  lines where it hides one in a way this cannot read. Anything but
 *  `headerShown: true` hides: a condition is hidden some of the time. */
function hiddenScreens(file) {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const names = new Set();
  const unread = [];

  // Whose options an object is: a <Stack.Screen name>'s, every screen's
  // (screenOptions), a record's key, or wherever its constant is used.
  const owners = (node, seen = new Set()) => {
    let up = node.parent;
    while (ts.isAsExpression(up) || ts.isSatisfiesExpression(up) || ts.isParenthesizedExpression(up)) up = up.parent;
    if (ts.isJsxExpression(up) && ts.isJsxAttribute(up.parent)) {
      const attribute = up.parent;
      if (attribute.name.getText() === "screenOptions") return ["*"];
      if (attribute.name.getText() !== "options") return null;
      const named = attribute.parent.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === "name");
      return named?.initializer && ts.isStringLiteral(named.initializer) ? [named.initializer.text] : null;
    }
    if (ts.isPropertyAssignment(up)) {
      return ts.isIdentifier(up.name) || ts.isStringLiteral(up.name) ? [up.name.text] : null;
    }
    if (ts.isVariableDeclaration(up) && ts.isIdentifier(up.name) && !seen.has(up.name.text)) {
      seen.add(up.name.text);
      const uses = [];
      const find = (n) => {
        if (ts.isIdentifier(n) && n.text === up.name.text && n !== up.name) uses.push(owners(n, seen));
        ts.forEachChild(n, find);
      };
      find(source);
      return uses.length > 0 && uses.every(Boolean) ? uses.flat() : null;
    }
    return null;
  };

  const visit = (node) => {
    const hides =
      (ts.isShorthandPropertyAssignment(node) && node.name.text === "headerShown") ||
      (ts.isPropertyAssignment(node) && node.name.getText() === "headerShown" && node.initializer.kind !== ts.SyntaxKind.TrueKeyword);
    if (hides) {
      const who = owners(node.parent);
      if (who) who.forEach((name) => names.add(name));
      else unread.push(source.getLineAndCharacterOfPosition(node.getStart()).line + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { names, unread };
}

/** What is wrong under `src`, held to `list`; a band file is found under the
 *  first of `bands` that has it. */
function topBandProblems(src, list, bands = [src]) {
  const routes = "app";
  const appDir = join(src, routes);
  const problems = [];
  const hidden = new Set();
  for (const layout of layouts(appDir)) {
    const at = relative(src, layout);
    const { names, unread } = hiddenScreens(layout);
    for (const line of unread) {
      problems.push(
        `${at}:${line}: this check cannot read whose header is hidden: write headerShown in the screen's own options={{ … }}, in the Stack's screenOptions={{ … }}, or in a record keyed by screen name.`,
      );
    }
    for (const name of names) {
      const files = screenFiles(dirname(layout), name);
      if (files === null) problems.push(`${at}: hides the header of "${name}", which is no route there.`);
      else files.forEach((file) => hidden.add(relative(appDir, file)));
    }
  }
  for (const route of hidden) {
    if (route in list) continue;
    problems.push(
      `${routes}/${route}: its layout hides the stack header, so this screen draws its own top band. Pad it with useSafeAreaInsets().top and add the route to OWN_TOP_BAND in lint/check-top-band.mjs, or keep the stack header.`,
    );
  }
  for (const [route, band] of Object.entries(list)) {
    if (!hidden.has(route)) {
      problems.push(`OWN_TOP_BAND lists ${routes}/${route}, but no layout hides its header: remove the entry.`);
      continue;
    }
    for (const file of [band ?? []].flat()) {
      const path = bands.map((dir) => join(dir, file)).find((p) => existsSync(p)) ?? join(src, file);
      const text = existsSync(path) ? readFileSync(path, "utf8") : "";
      if (/useSafeAreaInsets\(\)/.test(text) && /\binsets\.top\b/.test(text)) continue;
      problems.push(`${file}: the top band of ${routes}/${route} must pad the status bar: read useSafeAreaInsets() and pad insets.top.`);
    }
  }
  return problems;
}

const app = dirname(dirname(fileURLToPath(import.meta.url)));
const failures = [];

// The fixture breaks the rule four ways; each must be refused, and nothing else.
const WRONG = [
  /^app\/bands\/_layout\.tsx:\d+: this check cannot read/,
  /^app\/bands\/skipped\.tsx: its layout hides the stack header/,
  /^OWN_TOP_BAND lists app\/bands\/gone\.tsx/,
  /^components\/button\.tsx: the top band of app\/bands\/unpadded\.tsx/,
];
const refused = topBandProblems(join(app, "lint/fixture/src"), {
  "bands/unpadded.tsx": "components/button.tsx",
  "bands/gone.tsx": "components/button.tsx",
});
for (const want of WRONG) {
  if (!refused.some((line) => want.test(line))) failures.push(`fixture: nothing refused for ${want}`);
}
if (refused.length !== WRONG.length) failures.push(`fixture: expected ${WRONG.length} refusals, got ${refused.length}:\n  ${refused.join("\n  ")}`);

const shared = join(app, "shared/src");
failures.push(...topBandProblems(join(app, "consumer/src"), OWN_TOP_BAND, [shared]));
failures.push(...topBandProblems(join(app, "business/src"), BUSINESS_OWN_TOP_BAND, [join(app, "business/src"), shared]));
failures.push(...topBandProblems(join(app, "mini/src"), MINI_OWN_TOP_BAND, [shared]));

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(
  `top band: ${Object.keys(OWN_TOP_BAND).length + Object.keys(BUSINESS_OWN_TOP_BAND).length + Object.keys(MINI_OWN_TOP_BAND).length} routes draw their own, each under the status bar; ${WRONG.length} wrong fixtures refused, as designed`,
);
