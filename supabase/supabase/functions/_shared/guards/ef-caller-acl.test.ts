// THE EF NAME IS THE ACL (root CLAUDE.md): `actor-web-verb-noun`, exactly
// one caller per endpoint — the app named by `actor`. Nothing enforced that
// until now (MESITA-1600, found because web-business had four live calls
// into `admin-*`, correctly gated server-side but silently lying about
// who's allowed to call them). Same failure class as the migration ledger
// (MESITA-1594) and the mobile freeze (MESITA-1599): a convention written
// down as prose that no CI job reads is a convention that will drift.
//
// This scans every `<actor>-web-*` Edge Function name for a literal
// occurrence in each app's source tree and fails when it turns up in an
// app the actor doesn't own. It is a STRING search, not a call-graph
// analysis — cheap, and exactly the shape of drift that bit MESITA-1600
// (the EF name traveled as a literal into a `components/` file).
//
// A RATCHET, not a rewrite: running this cold found 21 existing violations —
// far more than the 4 MESITA-1600 named by hand — spanning a real
// architectural question (should web-business's operator actions route
// through web-admin instead, or do some of these EFs legitimately serve two
// consoles and need renaming?) that was explicitly NOT this test's call to
// make; deleting web-business (MESITA-2090) answered most of it.
// GRANDFATHERED_VIOLATIONS freezes today's known set: this fails on any NEW
// violation from here, and shrinks as each grandfathered one gets fixed —
// remove its line here in the same PR that fixes it.
//
// OUT OF SCOPE ON PURPOSE: `cron-*`, `internal-*`, `agent-*` (ElevenLabs'
// voice-agent tools), `webhook-*` and `public-*` — none has a caller this
// scan can verify by reading `apps/`.

import { assertEquals } from "jsr:@std/assert@1";

const FUNCTIONS_DIR = new URL("../../", import.meta.url);
const REPO_ROOT = new URL("../../../../../", import.meta.url);

/**
 * Which app directories a function whose first word is this caller may be
 * called from. During the MESITA-5449 renames a function still carries
 * `<caller>-web-*`; both spellings start with the caller word.
 */
const ACTOR_APPS: Record<string, readonly string[]> = {
  admin: ["web-admin"],
  // MESITA-4930 made the phone app the guest's client. MESITA-6434: the guest
  // web on mesita.ai (apps/web-landing) is its second, anonymous only.
  // MESITA-8182: Mesita Go at go.mesita.ai (apps/web-go) is its third.
  // The four consumer-reward-* functions have no app left (MESITA-8195);
  // MESITA-8169 deletes them.
  consumer: ["mobile", "web-landing", "web-go"],
  // MESITA-3103: the place's own console is back, on real data. MESITA-6338:
  // the phone app's Business side is its second client (docs/mobile-app/business-side.md).
  business: ["web-business", "mobile"],
  // MESITA-3240: service.mesita.ai (apps/web-service) closes a bill, with no
  // sign-in. The caller word is `service` since MESITA-5447 (Rules §2). Its
  // two service-reward-* functions have no caller either (MESITA-8195).
  service: ["web-service"],
  // The closed caller set (Rules §2, MESITA-5447) is CALLERS below; only the
  // callers with an app of their own are checked here. agent (ElevenLabs
  // tools), webhook (providers), cron (pg_cron), internal (other functions)
  // and public (calendar apps) have no app this scan can read.
};

/**
 * Known-as-of-MESITA-1600 violations, frozen so this test is a RATCHET
 * (catches new drift) rather than a blocker on fixing the 21 that already
 * existed the day this test landed. Each is `efName:strayApp`. Fixing one
 * — reroute the caller, or rename the EF if it legitimately serves both
 * consoles — removes its line here in the same PR. The eight
 * `admin-*:web-business` entries left with that app (MESITA-2089).
 *
 * Reviewed exceptions (MESITA-5981): the place page's Special Actions card
 * in web-business, shown only to super-admins, calls a function that
 * opens through requireAdminRequest. Its name says the door (admin-*);
 * the card says the screen. Moving the card into web-admin removes it.
 * The phone's Business › Admin is that page's twin and calls the same one
 * (MESITA-6393); apps/mobile/CLAUDE.md names it, and no other admin door.
 */
const GRANDFATHERED_VIOLATIONS = new Set<string>([
  "admin-place-reviews-reload:web-business",
  "admin-place-reviews-reload:mobile",
]);

async function efActorPrefixes(): Promise<string[]> {
  const names: string[] = [];
  for await (const entry of Deno.readDir(FUNCTIONS_DIR)) {
    if (!entry.isDirectory || entry.name === "_shared") continue;
    const actor = entry.name.split("-")[0];
    if (actor in ACTOR_APPS) {
      names.push(entry.name);
    }
  }
  return names.sort();
}

async function* walkSourceFiles(dir: URL): AsyncGenerator<string> {
  let entries;
  try {
    entries = Deno.readDir(dir);
  } catch {
    return;
  }
  for await (const entry of entries) {
    const child = new URL(
      entry.isDirectory ? `${entry.name}/` : entry.name,
      dir,
    );
    if (entry.isDirectory) {
      // `generated`: copies sync-shared writes into the phone app, whose comments
      // name other actors' functions (MESITA-4930).
      if (["node_modules", ".next", "generated"].includes(entry.name)) continue;
      yield* walkSourceFiles(child);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      yield await Deno.readTextFile(child);
    }
  }
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Every app under `apps/` that INVOKES `efName` — the name appearing as its
 * own complete quoted string literal (`"efName"` / `'efName'` / a
 * backtick-delimited one), which is how every invoke helper in this repo
 * takes the function name as an argument.
 *
 * Deliberately NOT a bare substring match: this codebase's comments name
 * other functions constantly for context (e.g. "the same backend
 * apps/mobile calls"), and a descriptive label string can legitimately
 * mention an EF by name mid-sentence inside ITS OWN unrelated string
 * literal ("today: business-web-suggest-promo)."). Only a quote
 * immediately before AND after the name is an argument, not prose.
 */
function appsReferencing(
  efName: string,
  appSources: Map<string, string[]>,
): string[] {
  const pattern = new RegExp(`["'\`]${escapeRegExp(efName)}["'\`]`);
  const hits: string[] = [];
  for (const [app, files] of appSources) {
    if (files.some((text) => pattern.test(text))) hits.push(app);
  }
  return hits;
}

/** An app's source folders: the phone apps are one workspace of four,
 *  shared/, consumer/, business/ and wallet/ (apps/mobile, MESITA-6935). */
const appSrcDirs = (app: string): URL[] =>
  (app === "mobile" ? ["shared/src/", "consumer/src/", "business/src/", "wallet/src/"] : ["src/"])
    .map((dir) => new URL(`apps/${app}/${dir}`, REPO_ROOT));

Deno.test("EF-NAME-IS-THE-ACL: an <actor>-web-* function is referenced only from its own app(s)", async () => {
  const efNames = await efActorPrefixes();
  const allApps = [...new Set(Object.values(ACTOR_APPS).flat())];

  // Read every app's source ONCE, not once per EF name — this is a few
  // hundred files total, and each is scanned against every EF name in
  // memory rather than re-read from disk per name.
  const appSources = new Map<string, string[]>();
  for (const app of allApps) {
    const files: string[] = [];
    for (const dir of appSrcDirs(app)) {
      for await (const text of walkSourceFiles(dir)) {
        files.push(text);
      }
    }
    appSources.set(app, files);
  }

  const newViolations: string[] = [];
  const seenGrandfathered = new Set<string>();
  for (const efName of efNames) {
    const actor = efName.split("-")[0];
    const allowed = new Set(ACTOR_APPS[actor]);
    const referencedBy = appsReferencing(efName, appSources);
    for (const app of referencedBy) {
      if (allowed.has(app)) continue;
      const key = `${efName}:${app}`;
      if (GRANDFATHERED_VIOLATIONS.has(key)) {
        seenGrandfathered.add(key);
        continue;
      }
      newViolations.push(
        `${efName} (actor "${actor}", allowed: ${
          [...allowed].join(", ")
        }) is also referenced from: ${app}`,
      );
    }
  }

  if (newViolations.length > 0) {
    throw new Error(
      `EF-name-is-the-ACL: ${newViolations.length} NEW violation(s) beyond the frozen MESITA-1600 set:\n` +
        newViolations.map((v) => `  - ${v}`).join("\n") +
        "\n\nEither the caller is wrong (route through the owning app's console " +
        "instead) or the EF's actor prefix no longer matches reality and the " +
        'function needs renaming (root CLAUDE.md: "The EF name is the ACL"). ' +
        "If this is an intentional, reviewed exception, add it to " +
        "GRANDFATHERED_VIOLATIONS with a reason — don't let the list grow silently.",
    );
  }

  // The other direction: a grandfathered entry that's no longer reproduced
  // is either fixed (remove the line — this is a passing test either way,
  // so nothing forces the cleanup, but a stale entry hides how close the
  // count really is to zero) or the app's source moved and the scan missed
  // it — worth a human glance either way, so this fails loudly rather than
  // quietly staying green forever.
  const stale = [...GRANDFATHERED_VIOLATIONS].filter((k) =>
    !seenGrandfathered.has(k)
  );
  if (stale.length > 0) {
    throw new Error(
      `GRANDFATHERED_VIOLATIONS lists ${stale.length} entr${
        stale.length === 1 ? "y" : "ies"
      } ` +
        `no longer found — remove from the allowlist if fixed, or re-check the scan:\n` +
        stale.map((v) => `  - ${v}`).join("\n"),
    );
  }
});

/** Rules §2 (MESITA-5447): every function's name starts with its caller. */
const CALLERS = new Set(["consumer", "business", "service", "admin", "agent", "webhook", "cron", "internal", "public"]);

Deno.test("CALLERS: every function's first word is a caller from Rules §2", async () => {
  const unknown: string[] = [];
  for await (const entry of Deno.readDir(FUNCTIONS_DIR)) {
    if (!entry.isDirectory || entry.name === "_shared") continue;
    if (!CALLERS.has(entry.name.split("-")[0])) unknown.push(entry.name);
  }
  assertEquals(unknown.sort(), [], "name the function <caller>-<thing>-<verb> (supabase/CLAUDE.md)");
});

// THE GUEST WEB IS ANONYMOUS ONLY (MESITA-6431, MESITA-6434): a visitor on
// mesita.ai never signs in (MESITA-6612), so apps/web-landing may name only
// the consumer functions the shared anonymous gate marks open or quiet, and
// Add a place's ungated calls (WEB_ANONYMOUS_ADD). Anything else (an
// action, a member read, a sign-in call missing from both lists) is a write
// or a session path the web must not have. The two lists are read from the
// gate's own source, the table the phone and the web both obey.
const GATE_FILE = new URL(
  "packages/place-profile/src/lib/anonymous-gate.ts",
  REPO_ROOT,
);

// ONE RULE OUTSIDE THE TWO LISTS (MESITA-6437): the gate passes a visitor's
// consumer-activity-track only for `kind: "viewed"` (a signed-out view
// counts, MESITA-4326) and turns every other kind into the app. The place
// screen sends that view and nothing else. The test checks the gate still
// says so, so the allowance cannot outlive the rule.
const GATE_VIEW_ONLY = "consumer-activity-track";

// ADD A PLACE WITH NO SIGN-IN (MESITA-6612, Pato 2026-12-10: "Primero
// agregas el negocio y luego lo reclamas"; it replaced MESITA-6500's phone
// code): mesita.ai's Add a place calls these two anonymous doors directly,
// with the publishable key and no session. They read no session, so nothing
// on the web holds one. Its place search, consumer-places-suggest, goes
// past the gate too (MESITA-6635): the gate answers it empty for Search, and
// the server serves anonymous callers with a per-caller limit.
const WEB_ANONYMOUS_ADD: ReadonlySet<string> = new Set([
  "consumer-places-suggest",
  "consumer-place-create-anonymous-get",
  "consumer-place-create-anonymous-start",
  // MESITA-6904: a place's Upgrade page buys Premier with no sign-in, through
  // its own two anonymous doors.
  "consumer-premier-anonymous-get",
  "consumer-premier-anonymous-start",
  // MESITA-7422: the web's own words, read on its server.
  "consumer-texts-get",
  // MESITA-7445: the Contact form, sent with no sign-in.
  "consumer-contact-send",
]);

function gateSet(source: string, name: string): Set<string> {
  const block = source.match(
    new RegExp(`const ${name}: ReadonlySet<string> = new Set\\(\\[([\\s\\S]*?)\\]\\);`),
  );
  if (!block) throw new Error(`anonymous-gate.ts: no ${name} set found`);
  return new Set([...block[1].matchAll(/"([a-z0-9-]+)"/g)].map((m) => m[1]));
}

Deno.test("GUEST-WEB-ANONYMOUS: web-landing calls only functions the anonymous gate marks open or quiet", async () => {
  const gate = await Deno.readTextFile(GATE_FILE);
  const open = gateSet(gate, "OPEN");
  const quiet = gateSet(gate, "QUIET");
  // Not vacuous: the gate's lists were read, and so was the app.
  if (open.size === 0 || quiet.size === 0) {
    throw new Error("anonymous-gate.ts: OPEN or QUIET parsed empty");
  }
  const viewOnly = new RegExp(
    `if \\(fn === "${GATE_VIEW_ONLY}"\\) \\{[\\s\\S]*?if \\(body\\.kind === "viewed"\\) return \\{ kind: "pass" \\};`,
  ).test(gate);
  if (!viewOnly) {
    throw new Error(`anonymous-gate.ts: no longer passes a visitor's ${GATE_VIEW_ONLY} for kind "viewed" only`);
  }
  const files: string[] = [];
  for await (
    const text of walkSourceFiles(new URL("apps/web-landing/src/", REPO_ROOT))
  ) files.push(text);
  if (files.length === 0) throw new Error("apps/web-landing/src: no source read");

  const consumer = (await efActorPrefixes()).filter((n) =>
    n.startsWith("consumer-")
  );
  const app = new Map([["web-landing", files]]);
  const walled = consumer.filter((fn) =>
    appsReferencing(fn, app).length > 0 && !open.has(fn) && !quiet.has(fn) &&
    fn !== GATE_VIEW_ONLY && !WEB_ANONYMOUS_ADD.has(fn)
  );
  assertEquals(
    walled,
    [],
    "apps/web-landing names a consumer function the anonymous gate does not mark open or quiet",
  );
});
