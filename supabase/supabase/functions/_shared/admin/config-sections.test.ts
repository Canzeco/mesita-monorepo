// _shared/admin/config-sections.test.ts
//
// One round trip per SECTION, all ten, against a stand-in for the one
// app_config chain _shared/admin/write-config.ts runs. Ten cases, not one case and
// nine assumptions: the whole point of MESITA-1724's registry is that the
// sections are NOT the same function ten times, so a test that exercised the
// generic path and inferred the rest would prove nothing about the four that
// carry their own validation.
//
// Each section is asserted three ways:
//   READ    the registry key resolves and hands back a config.
//   WRITE   a payload today's console actually sends lands, and the response
//           carries the section's own success shape.
//   REFUSE  a representative bad payload does not land as sent — either a 4xx
//           (the four validating sections plus reservations) or the clamp the
//           coercing sections apply instead. Every section has one; which kind
//           it is IS the section's contract.
//
// The stale-save 409 (rewards) and the enricher's ranged-knob refusal are
// pinned here explicitly: they are the two behaviours the collapse was most
// able to lose, and neither had a test that ran the handler before.

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  CONFIG_SECTION_KEYS,
  CONFIG_SECTIONS,
  readConfigSection,
  writeConfigSection,
} from "./config-sections.ts";
import { isIsoTimestamp, writeAppConfig } from "./write-config.ts";
// The saved blob holds every known flag; flagsFrom fills the ones a case
// does not name with off, so a new flag does not rewrite these cases.
import { flagsFrom } from "../core/flags.ts";

const STAMP = "2026-09-09T00:00:00.000Z";
const USER = "11111111-2222-3333-4444-555555555555";

/** The row's updated_at after its nth write: a real timestamp, one second
 *  on per write, as the row's trigger stamps it. */
const stampAfter = (n: number) => new Date(Date.parse(STAMP) + n * 1000).toISOString();

type Row = Record<string, unknown>;

/** The push switches with nothing stored (Genesis L3, MESITA-5697). */
const PUSH_DEFAULTS = {
  voucher_principal_credited: true,
  bonus_credited: true,
  bill_payment_completed: true,
  reservation_made: true,
  reservation_finished: true,
  reservation_needs_answer: true,
  other: false,
};

function seedRow(): Row {
  return {
    discovery_config: null,
    money_config: null,
    enrichment_config: null,
    enrichment_triggers: null,
    models_config: null,
    reservations_config: null,
    feature_flags: null,
    notifications_config: null,
    updated_at: STAMP,
    updated_by: null,
  };
}

/**
 * Stand-in for the two chains the config door runs plus the reservations
 * read's needs-attention feed. `update` mutates the row, so a write followed
 * by a read sees what actually landed.
 */
function fakeAdmin(row: Row): SupabaseClient {
  let writes = 0;
  const pick = (columns: string): Row => {
    const out: Row = {};
    for (const c of columns.split(",").map((s) => s.trim())) out[c] = row[c];
    return out;
  };
  return {
    from(table: string) {
      if (table !== "app_config") {
        // deno-lint-ignore no-explicit-any
        const chain: any = {};
        chain.select = () => chain;
        chain.or = () => chain;
        chain.order = () => chain;
        chain.limit = () => Promise.resolve({ data: [], error: null });
        return chain;
      }
      return {
        select: (columns: string) => ({
          eq: () => ({
            maybeSingle: () =>
              Promise.resolve({ data: pick(columns), error: null }),
          }),
        }),
        // `.eq("updated_at", x)` makes the write conditional (MESITA-4454):
        // a filter that does not match the row writes nothing.
        update: (patch: Row) => {
          const filters: Array<[string, unknown]> = [];
          const land = () => {
            const match = filters.every(([c, v]) => c === "id" || row[c] === v);
            if (match) Object.assign(row, patch, { updated_at: stampAfter(++writes) });
            return match;
          };
          // deno-lint-ignore no-explicit-any
          const chain: any = {
            eq: (c: string, v: unknown) => (filters.push([c, v]), chain),
            select: (columns: string) => ({
              single: () => (land(), Promise.resolve({ data: pick(columns), error: null })),
              maybeSingle: () => Promise.resolve({ data: land() ? pick(columns) : null, error: null }),
            }),
          };
          return chain;
        },
      };
    },
    // deno-lint-ignore no-explicit-any
  } as any as SupabaseClient;
}

async function body(res: Response): Promise<Row> {
  return await res.json() as Row;
}

/** What a bad payload must do: refuse with a status, or clamp on the way in. */
type Refusal =
  | { status: number; contains: string }
  | { clamped: (saved: Row) => void };

type SectionCase = {
  /** A payload the console sends today. */
  valid: Row;
  /** The section's own success shape, plus what must have landed. */
  assertSaved: (saved: Row, row: Row) => void;
  /** A payload that must not land as sent. */
  invalid: Row;
  refuse: Refusal;
};

const CASES: Record<string, SectionCase> = {
  discovery: {
    // The Catalog box's Save (MESITA-2909, MESITA-3083): the half distance,
    // the exponent, the Popularity root and the page size. The stamp the
    // page loaded rides along: discovery refuses a save without it
    // (MESITA-5631).
    valid: {
      config: {
        params: { proximity: { halfKm: 3, exponent: 2 }, popularity: { root: 0.5 } },
        map: { catalogPageSize: 30 },
      },
      expectedUpdatedAt: STAMP,
    },
    assertSaved: (saved) => {
      const c = saved.config as Row;
      assertEquals(((c.params as Row).proximity as Row).halfKm, 3);
      assertEquals(((c.params as Row).proximity as Row).exponent, 2);
      assertEquals(((c.params as Row).popularity as Row).root, 0.5);
      assertEquals((c.map as Row).catalogPageSize, 30);
      assert(c.map && typeof c.map === "object", "map missing");
    },
    // Coerced, not stored as sent: a root of 0 lands clamped at 0.1, a
    // half distance of 999 at 100, a typed bag's retired field (the reach,
    // MESITA-2703) and a top-level retired key (the linear `balance`) are
    // dropped. An untyped key under `params` (the weights table
    // `params.modes`, MESITA-2687) waits for its migration (H-2, MESITA-4454).
    invalid: {
      config: {
        params: {
          popularity: { halfReviews: 0, root: 0 },
          proximity: { reachKm: 99, halfKm: 999 },
          modes: { nearby: { proximity: 2 } },
        },
        balance: { proximity: 2 },
      },
      expectedUpdatedAt: STAMP,
    },
    refuse: {
      clamped: (saved) => {
        const c = saved.config as Row;
        assertEquals((c.params as Row).popularity, { root: 0.1, starsPower: 6 });
        assertEquals((c.params as Row).proximity, { halfKm: 100, exponent: 1 });
        assertEquals("modes" in (c.params as Row), true);
        assertEquals("balance" in c, false);
      },
    },
  },

  enricher: {
    // FLAT knobs, not { config } — the one section shaped that way. Google
    // keep and Google analyze move together because the funnel lock below
    // reads BOTH the incoming keys and the stored ones.
    valid: { gatherGoogleImages: 8, analyzeGoogleImages: 8, gatherReviews: 20, expectedUpdatedAt: STAMP },
    assertSaved: (saved, row) => {
      // The success shape spreads the config at the top level; there is no
      // `config` key and the console reads atlas* straight off the body.
      assertEquals(saved.enrichGatherGoogleImages, 8);
      assertEquals(saved.enrichGatherReviews, 20);
      assertEquals((row.enrichment_config as Row).enrichGatherGoogleImages, 8);
    },
    invalid: { gatherGoogleImages: 99, expectedUpdatedAt: STAMP },
    refuse: { status: 400, contains: "gatherGoogleImages must be an integer 1-10" },
  },

  models: {
    // An older console still sends the dead `supabase` / `ojo` / `stories` keys
    // (MESITA-2144, MESITA-4766): the save lands, and they are not written back.
    valid: {
      config: { memo: { model: "gpt-4o" }, supabase: { model: "gpt-4o" }, ojo: { model: "gpt-4o" }, stories: { model: "gpt-4o" } },
      expectedUpdatedAt: STAMP,
    },
    assertSaved: (saved, row) => {
      assertEquals(((saved.config as Row).memo as Row).model, "gpt-4o");
      // The new stamp, which the page's next save sends back (MESITA-5979).
      assertEquals(saved.updatedAt, stampAfter(1));
      const stored = row.models_config as Row;
      assertEquals(stored.v, 1);
      // MESITA-4766: the story check's model went with Stories; a sent
      // `stories` key is not written back either.
      assertEquals(Object.keys(stored).sort(), ["embeddings", "enricher", "memo", "v"]);
      assertEquals(stored.enricher, { model: "gpt-6-luna" });
    },
    invalid: { config: "not an object", expectedUpdatedAt: STAMP },
    refuse: { status: 400, contains: "config must be an object" },
  },

  reservations: {
    // A deployed console may still post the retired priority / disabled /
    // attempts (MESITA-2144) and respectAdminOverride (MESITA-2424) keys: the
    // save lands, and they are not written back.
    valid: {
      config: { priority: ["phone"], disabled: [], respectAdminOverride: true, attempts: 2 },
      expectedUpdatedAt: STAMP,
    },
    assertSaved: (saved, row) => {
      assertEquals((saved.config as Row).reminder, { enabled: false });
      const stored = row.reservations_config as Row;
      for (const key of ["priority", "disabled", "attempts", "respectAdminOverride"]) {
        assertEquals(key in stored, false, `${key} was written back`);
      }
    },
    invalid: {
      config: { testCall: "yes" },
      expectedUpdatedAt: STAMP,
    },
    refuse: { status: 400, contains: "testCall must be an object" },
  },

  flags: {
    // One flag flipped on. A name that is not a flag (retired, or a typo) is
    // dropped, and the flag the save did not send stays off.
    // The stamp the page loaded rides along: flags refuse a save without it.
    valid: { config: { genesis_onboard: true, retired_flag: true }, expectedUpdatedAt: STAMP },
    assertSaved: (saved, row) => {
      assertEquals(saved.config, flagsFrom({ credit_account_document: false, genesis_onboard: true }));
      assertEquals(row.feature_flags, flagsFrom({ credit_account_document: false, genesis_onboard: true }));
    },
    // Refused, never read as off: "yes" is not a switch position.
    invalid: { config: { genesis_onboard: "yes" }, expectedUpdatedAt: STAMP },
    refuse: { status: 400, contains: "genesis_onboard must be true or false" },
  },

  notifications: {
    // One switch turned off. Only the saved switch is stored; the others
    // keep reading their defaults.
    valid: { config: { bonus_credited: false }, expectedUpdatedAt: STAMP },
    assertSaved: (saved, row) => {
      assertEquals(saved.config, { ...PUSH_DEFAULTS, bonus_credited: false });
      assertEquals(row.notifications_config, { bonus_credited: false });
    },
    // Refused, never dropped: a switch for an event nothing sends.
    invalid: { config: { place_liked: true }, expectedUpdatedAt: STAMP },
    refuse: { status: 400, contains: 'unknown event type "place_liked"' },
  },

  money: {
    // One card's save: the pay window alone. The keys it did not send read
    // their defaults, and only the sent key is written to the blob.
    valid: { config: { guest_pay_window_minutes: 15 }, expectedUpdatedAt: STAMP },
    assertSaved: (saved, row) => {
      assertEquals(saved.config, {
        buying_paused: false,
        guest_pay_window_minutes: 15,
        express_wallets: ["apple_pay", "google_pay"],
        guest_grace_seconds: 30,
        waiter_grace_seconds: 15,
      });
      assertEquals(row.money_config, { guest_pay_window_minutes: 15 });
    },
    // Refused, never read as the default: 4 minutes is under the window.
    invalid: { config: { guest_pay_window_minutes: 4 }, expectedUpdatedAt: STAMP },
    refuse: { status: 400, contains: "guest_pay_window_minutes must be an integer 5-120" },
  },

  checkout_copy: {
    // One line in one language (MESITA-5600). The lines it did not send read
    // their defaults, and only the sent line is written, under its own key
    // of money_config.
    valid: { config: { no_refund: { es: "Sin reembolsos." } }, expectedUpdatedAt: STAMP },
    assertSaved: (saved, row) => {
      assertEquals(saved.config, {
        no_refund: { en: "Credits are not refundable.", es: "Sin reembolsos." },
        invoice: {
          en: "Need an invoice? Ask the restaurant directly.",
          es: "¿Necesitas factura? Pídela directamente al restaurante.",
        },
        staff_refund: {
          en: "Voucher purchases are not refunded. If a charge was a mistake, write to Mesita.",
          es: "Las compras de vouchers no se reembolsan. Si un cargo fue un error, escribe a Mesita.",
        },
        place_no_refund: {
          en: "No refunds once the place is added or the plan starts.",
          es: "No hay reembolsos una vez agregado el lugar o iniciado el plan.",
        },
      });
      assertEquals(row.money_config, { checkout_copy: { no_refund: { es: "Sin reembolsos." } } });
    },
    // Refused, never read as the default: an empty legal line.
    invalid: { config: { invoice: { en: "" } }, expectedUpdatedAt: STAMP },
    refuse: { status: 400, contains: "invoice.en must not be empty" },
  },


};

Deno.test("every registry key has a round-trip case — no section rides on another's proof", () => {
  assertEquals(
    CONFIG_SECTION_KEYS,
    Object.keys(CASES).sort(),
    "a section was added to the registry without a case in this file, or vice versa",
  );
});

for (const key of Object.keys(CASES).sort()) {
  const kase = CASES[key];

  Deno.test(`${key}: reads back a config`, async () => {
    const row = seedRow();
    const res = await readConfigSection(fakeAdmin(row), key);
    assertEquals(res.status, 200, `${key} read did not answer 200`);
    const payload = await body(res);
    assertEquals(payload.ok, true);
    assert("config" in payload, `${key} read returned no config key`);
  });

  Deno.test(`${key}: accepts the payload the console sends`, async () => {
    const row = seedRow();
    const res = await writeConfigSection(
      { admin: fakeAdmin(row), userId: USER, body: kase.valid },
      key,
    );
    assertEquals(
      res.status,
      200,
      `${key} refused a valid save: ${await res.clone().text()}`,
    );
    const payload = await body(res);
    assertEquals(payload.ok, true);
    assertEquals(row.updated_by, USER, `${key} did not stamp updated_by`);
    kase.assertSaved(payload, row);
  });

  Deno.test(`${key}: does not store a bad payload as sent`, async () => {
    const row = seedRow();
    const res = await writeConfigSection(
      { admin: fakeAdmin(row), userId: USER, body: kase.invalid },
      key,
    );
    const payload = await body(res);
    if ("status" in kase.refuse) {
      assertEquals(
        res.status,
        kase.refuse.status,
        `${key} answered ${res.status}, body: ${JSON.stringify(payload)}`,
      );
      assertEquals(payload.ok, false);
      assertStringIncludes(String(payload.error), kase.refuse.contains);
      return;
    }
    assertEquals(
      res.status,
      200,
      `${key} coerces rather than refuses, so this should have landed`,
    );
    kase.refuse.clamped(payload);
  });
}

// ── The two refusals the collapse was most able to lose ────────────────────

Deno.test("enricher: the image-funnel lock reads the STORED knobs, not just the sent ones", async () => {
  const row = seedRow();
  // Google keep alone, below the analyze count already on the row. The lock
  // has to compare the merged funnel or a one-knob save could quietly ask the
  // pipeline to analyze more images than it downloads.
  const res = await writeConfigSection(
    { admin: fakeAdmin(row), userId: USER, body: { gatherGoogleImages: 5, expectedUpdatedAt: STAMP } },
    "enricher",
  );
  assertEquals(res.status, 400);
  assertStringIncludes(
    String((await body(res)).error),
    "can't exceed Google images kept",
  );
  assertEquals(row.enrichment_config, null, "a refused funnel save still wrote");
});

Deno.test("an unknown section is a 400 on both doors, never a silent no-op", async () => {
  const row = seedRow();
  const read = await readConfigSection(fakeAdmin(row), "sourcing");
  assertEquals(read.status, 400);
  assertStringIncludes(String((await body(read)).error), "unknown config section");

  const write = await writeConfigSection(
    { admin: fakeAdmin(row), userId: USER, body: { section: "sourcing" } },
    "sourcing",
  );
  assertEquals(write.status, 400);
  assertEquals(row.updated_by, null, "an unknown section still touched the row");
});

Deno.test("an inherited key is unknown too, not a handler with no column", async () => {
  // `CONFIG_SECTIONS["__proto__"]` is a truthy object. A `if (!section)` guard
  // would hand it to the generic read, which would build a select on
  // `undefined` and answer 500 on a PostgREST parse error instead of saying
  // which section names are real.
  const row = seedRow();
  for (const key of ["__proto__", "constructor", "toString"]) {
    const res = await readConfigSection(fakeAdmin(row), key);
    assertEquals(res.status, 400, `${key} was not rejected as unknown`);
    assertStringIncludes(String((await body(res)).error), "unknown config section");
  }
});

Deno.test("every section declares an app_config column and a normalizer", () => {
  for (const key of CONFIG_SECTION_KEYS) {
    const section = CONFIG_SECTIONS[key];
    assert(
      section.column.endsWith("_config") || section.column.endsWith("_triggers") ||
        section.column === "feature_flags",
      `${key} names a column that is not an app_config jsonb: ${section.column}`,
    );
    assertEquals(typeof section.normalize, "function", `${key} has no normalizer`);
  }
});

// ── MESITA-4454: the Discovery write keeps what it did not send, and a stale
// page cannot overwrite a newer save ─────────────────────────────────────────

Deno.test("discovery: an old-shape save keeps params.recipes, params.mix and retired keys (H-2)", async () => {
  const row = seedRow();
  row.discovery_config = {
    params: {
      recipes: { nearby: { halfKm: 0.3, distanceExp: 4, googleExp: 0.33, premierExp: 0 } },
      mix: { adEvery: 3 },
      popularity: { root: 0.2, starsPower: 6 },
    },
    map: { popularityRoot: 0.4, placesShown: 40 },
  };
  // What a console from before the recipes sends: the old params, no
  // recipes, no mix.
  const res = await writeConfigSection(
    {
      admin: fakeAdmin(row),
      userId: USER,
      body: {
        config: { params: { proximity: { halfKm: 2, exponent: 1 }, popularity: { root: 0.5 } }, map: { placesShown: 30 } },
        expectedUpdatedAt: STAMP,
      },
    },
    "discovery",
  );
  assertEquals(res.status, 200);
  const stored = row.discovery_config as Row;
  const params = stored.params as Row;
  assertEquals((params.recipes as Row).nearby, {
    halfKm: 0.3, distanceExp: 4, googleExp: 0.33, starsExp: 12, foursquareFactor: 1, foursquareExponent: 20, premierExp: 0, offersExp: 0, timingExp: 3, batch: 10,
  });
  assertEquals((params.mix as Row).adEvery, 3);
  assertEquals((params.popularity as Row).root, 0.5);
  assertEquals((stored.map as Row).popularityRoot, 0.4);
  assertEquals((stored.map as Row).placesShown, 30);
  // And the answer carries what landed.
  const saved = (await body(res)).config as Row;
  assertEquals(((saved.params as Row).mix as Row).adEvery, 3);
});

Deno.test("discovery: saving one card never drops another's keys, in either order", async () => {
  const row = seedRow();
  const admin = fakeAdmin(row);
  const mixing = { config: { params: { mix: { adEvery: 2, temperature: { nearby: 0.1, popular: 0.4 } } }, map: { catalogPageSize: 25 } } };
  const mapCard = { config: { map: { placesShown: 33, dotsShown: 120, reloadIdleSec: 2 } } };
  for (const order of [[mixing, mapCard], [mapCard, mixing]]) {
    row.discovery_config = null;
    for (const b of order) {
      // One page, two cards: each save carries the stamp the one before left.
      const res = await writeConfigSection(
        { admin, userId: USER, body: { ...b, expectedUpdatedAt: row.updated_at } },
        "discovery",
      );
      assertEquals(res.status, 200);
    }
    const c = row.discovery_config as Row;
    assertEquals(((c.params as Row).mix as Row).adEvery, 2);
    assertEquals((c.map as Row).catalogPageSize, 25);
    assertEquals((c.map as Row).placesShown, 33);
    assertEquals((c.map as Row).dotsShown, 120);
  }
});

Deno.test("discovery: expectedUpdatedAt makes the write conditional; a stale page gets 409 config_conflict (H-3)", async () => {
  const row = seedRow();
  const admin = fakeAdmin(row);
  // Two pages load the same updatedAt.
  const loaded = String(row.updated_at);
  const first = await writeConfigSection(
    { admin, userId: USER, body: { config: { params: { mix: { adEvery: 2 } } }, expectedUpdatedAt: loaded } },
    "discovery",
  );
  assertEquals(first.status, 200);
  const firstBody = await body(first);
  assert(firstBody.updatedAt !== loaded, "the save did not move updatedAt");
  // The second page still holds the old stamp: refused, nothing written.
  const second = await writeConfigSection(
    { admin, userId: USER, body: { config: { params: { mix: { adEvery: 5 } } }, expectedUpdatedAt: loaded } },
    "discovery",
  );
  assertEquals(second.status, 409);
  const refused = await body(second);
  assertEquals([refused.ok, refused.code], [false, "config_conflict"]);
  assertEquals((((row.discovery_config as Row).params as Row).mix as Row).adEvery, 2);
  // With the fresh stamp it lands.
  const third = await writeConfigSection(
    { admin, userId: USER, body: { config: { params: { mix: { adEvery: 5 } } }, expectedUpdatedAt: firstBody.updatedAt } },
    "discovery",
  );
  assertEquals(third.status, 200);
  assertEquals((((row.discovery_config as Row).params as Row).mix as Row).adEvery, 5);
  // A non-string precondition is refused before any write.
  const bad = await writeConfigSection(
    { admin, userId: USER, body: { config: {}, expectedUpdatedAt: 12 } },
    "discovery",
  );
  assertEquals(bad.status, 400);
});

// ── MESITA-5569: two overlapping saves of the flags; the second is refused ──

Deno.test("flags: expectedUpdatedAt makes the write conditional; a stale page gets 409 config_conflict and writes nothing", async () => {
  const row = seedRow();
  const admin = fakeAdmin(row);
  // Two pages load the same updatedAt.
  const loaded = String(row.updated_at);
  const first = await writeConfigSection(
    { admin, userId: USER, body: { config: { genesis_onboard: true }, expectedUpdatedAt: loaded } },
    "flags",
  );
  assertEquals(first.status, 200);
  const firstBody = await body(first);
  assert(firstBody.updatedAt !== loaded, "the save did not move updatedAt");
  // The second page still holds the old stamp: refused, nothing written.
  const afterFirst = { ...row };
  const second = await writeConfigSection(
    {
      admin,
      userId: "99999999-2222-3333-4444-555555555555",
      body: { config: { genesis_onboard: false, credit_account_document: true }, expectedUpdatedAt: loaded },
    },
    "flags",
  );
  assertEquals(second.status, 409);
  const refused = await body(second);
  assertEquals([refused.ok, refused.code], [false, "config_conflict"]);
  assertEquals(row, afterFirst);
  // With the stamp the first save answered, it lands and the answer carries it.
  const third = await writeConfigSection(
    { admin, userId: USER, body: { config: { credit_account_document: true }, expectedUpdatedAt: firstBody.updatedAt } },
    "flags",
  );
  assertEquals(third.status, 200);
  assertEquals((await body(third)).config, flagsFrom({ credit_account_document: true, genesis_onboard: true }));
  assertEquals(row.feature_flags, flagsFrom({ credit_account_document: true, genesis_onboard: true }));
  // A non-string precondition is refused before any write.
  const bad = await writeConfigSection(
    { admin, userId: USER, body: { config: { genesis_onboard: false }, expectedUpdatedAt: 12 } },
    "flags",
  );
  assertEquals(bad.status, 400);
  assertEquals(row.feature_flags, flagsFrom({ credit_account_document: true, genesis_onboard: true }));
});

// ── MESITA-5617: a flags save with no stamp is refused, never written blind ──

Deno.test("flags: a save with no expectedUpdatedAt gets 409 config_conflict and writes nothing", async () => {
  const row = seedRow();
  row.feature_flags = { genesis_onboard: true };
  const admin = fakeAdmin(row);
  const before = { ...row };
  for (const stamp of [{}, { expectedUpdatedAt: null }, { expectedUpdatedAt: "" }]) {
    const res = await writeConfigSection(
      { admin, userId: USER, body: { config: { genesis_onboard: false }, ...stamp } },
      "flags",
    );
    assertEquals(res.status, 409, `a save with ${JSON.stringify(stamp)} was not refused`);
    const refused = await body(res);
    assertEquals([refused.ok, refused.code], [false, "config_conflict"]);
    assertEquals(row, before, `a save with ${JSON.stringify(stamp)} still wrote`);
  }
  // The same save with the stamp the page loaded lands.
  const ok = await writeConfigSection(
    { admin, userId: USER, body: { config: { genesis_onboard: false }, expectedUpdatedAt: STAMP } },
    "flags",
  );
  assertEquals(ok.status, 200);
  assertEquals(row.feature_flags, flagsFrom({ credit_account_document: false, genesis_onboard: false }));
});

// ── MESITA-5697: the push switches ──────────────────────────────────────────

Deno.test("notifications: with nothing stored the read answers the defaults and names every event", async () => {
  for (const stored of [null, {}]) {
    const row = seedRow();
    row.notifications_config = stored;
    const res = await readConfigSection(fakeAdmin(row), "notifications");
    assertEquals(res.status, 200);
    const read = await body(res);
    assertEquals(read.config, PUSH_DEFAULTS);
    assertEquals(read.updatedAt, STAMP);
    const known = read.known as Array<{ name: string; label: string; default: boolean }>;
    assertEquals(Object.fromEntries(known.map((k) => [k.name, k.default])), PUSH_DEFAULTS);
    assert(known.every((k) => k.label.length > 0), "an event has no label");
  }
});

Deno.test("notifications: one switch saved off is read back off and leaves the others; a later save keeps it", async () => {
  const row = seedRow();
  row.notifications_config = { other: true, retired_event: true };
  const admin = fakeAdmin(row);
  const first = await writeConfigSection(
    { admin, userId: USER, body: { config: { reservation_made: false }, expectedUpdatedAt: STAMP } },
    "notifications",
  );
  assertEquals(first.status, 200);
  const firstBody = await body(first);
  assertEquals(firstBody.config, { ...PUSH_DEFAULTS, reservation_made: false, other: true });
  assertEquals(row.notifications_config, { reservation_made: false, other: true });
  assertEquals(row.updated_by, USER);
  const read = await body(await readConfigSection(admin, "notifications"));
  assertEquals(read.config, { ...PUSH_DEFAULTS, reservation_made: false, other: true });
  // A second save of another switch does not turn the first back on.
  const second = await writeConfigSection(
    { admin, userId: USER, body: { config: { other: false }, expectedUpdatedAt: firstBody.updatedAt } },
    "notifications",
  );
  assertEquals(second.status, 200);
  assertEquals((await body(second)).config, { ...PUSH_DEFAULTS, reservation_made: false });
  assertEquals(row.notifications_config, { reservation_made: false, other: false });
});

Deno.test("notifications: a save with no stamp or a stale stamp gets 409 config_conflict and writes nothing", async () => {
  const row = seedRow();
  row.notifications_config = { other: true };
  const admin = fakeAdmin(row);
  const before = structuredClone(row);
  for (const stamp of [{}, { expectedUpdatedAt: null }, { expectedUpdatedAt: "" }, { expectedUpdatedAt: "2026-09-08T00:00:00.000Z" }]) {
    const res = await writeConfigSection(
      { admin, userId: USER, body: { config: { other: false }, ...stamp } },
      "notifications",
    );
    assertEquals(res.status, 409, `a save with ${JSON.stringify(stamp)} was not refused`);
    const refused = await body(res);
    assertEquals([refused.ok, refused.code], [false, "config_conflict"]);
    assertEquals(row, before, `a save with ${JSON.stringify(stamp)} still wrote`);
  }
  // Two pages load the same stamp: the first save lands, the second is refused.
  const first = await writeConfigSection(
    { admin, userId: USER, body: { config: { other: false }, expectedUpdatedAt: STAMP } },
    "notifications",
  );
  assertEquals(first.status, 200);
  const afterFirst = structuredClone(row);
  const second = await writeConfigSection(
    { admin, userId: USER, body: { config: { bonus_credited: false }, expectedUpdatedAt: STAMP } },
    "notifications",
  );
  assertEquals(second.status, 409);
  assertEquals(row, afterFirst);
});

Deno.test("notifications: an unknown event type, a non-boolean and a non-object are 400 and write nothing", async () => {
  const row = seedRow();
  const admin = fakeAdmin(row);
  const before = structuredClone(row);
  const bad: Array<[unknown, string]> = [
    [{ place_liked: true }, 'unknown event type "place_liked"'],
    // One good switch beside an unknown one: nothing lands.
    [{ other: true, likes: false }, 'unknown event type "likes"'],
    [{ toString: true }, 'unknown event type "toString"'],
    [{ other: "yes" }, "other must be true or false"],
    [{ bonus_credited: null }, "bonus_credited must be true or false"],
    [["other"], "config must be an object"],
    [null, "config must be an object"],
  ];
  for (const [config, message] of bad) {
    const res = await writeConfigSection(
      { admin, userId: USER, body: { config, expectedUpdatedAt: STAMP } },
      "notifications",
    );
    assertEquals(res.status, 400, JSON.stringify(config));
    assertStringIncludes(String((await body(res)).error), message);
    assertEquals(row, before, `${JSON.stringify(config)} still wrote`);
  }
});

// ── MESITA-5631: a discovery save with no stamp is refused, never written
// blind; a stamp that is not a timestamp is 400 on every section that takes one

Deno.test("discovery: a save with no expectedUpdatedAt gets 409 config_conflict and writes nothing", async () => {
  const row = seedRow();
  row.discovery_config = { params: { mix: { adEvery: 3 } } };
  const admin = fakeAdmin(row);
  const before = structuredClone(row);
  for (const stamp of [{}, { expectedUpdatedAt: null }, { expectedUpdatedAt: "" }]) {
    const res = await writeConfigSection(
      { admin, userId: USER, body: { config: { params: { mix: { adEvery: 9 } } }, ...stamp } },
      "discovery",
    );
    assertEquals(res.status, 409, `a save with ${JSON.stringify(stamp)} was not refused`);
    const refused = await body(res);
    assertEquals([refused.ok, refused.code], [false, "config_conflict"]);
    assertEquals(row, before, `a save with ${JSON.stringify(stamp)} still wrote`);
  }
  // The same save with the stamp the page loaded lands.
  const ok = await writeConfigSection(
    { admin, userId: USER, body: { config: { params: { mix: { adEvery: 9 } } }, expectedUpdatedAt: STAMP } },
    "discovery",
  );
  assertEquals(ok.status, 200);
  assertEquals((((row.discovery_config as Row).params as Row).mix as Row).adEvery, 9);
});

/** A save each section takes when its stamp is the row's: every section, since
 *  none writes without one (MESITA-5979). The enricher's knobs are flat. */
const STAMPED_SAVES: Record<string, Row> = {
  flags: { config: { genesis_onboard: true } },
  notifications: { config: { other: true } },
  discovery: { config: { params: { mix: { adEvery: 9 } } } },
  money: { config: { buying_paused: true } },
  checkout_copy: { config: { invoice: { en: "Ask the restaurant." } } },
  enricher: { gatherReviews: 20 },
  models: { config: { memo: { model: "gpt-4o" } } },
  reservations: { config: { testCall: { enabled: false } } },
};

Deno.test("every section's save is stamped: STAMPED_SAVES names every registry key", () => {
  assertEquals(Object.keys(STAMPED_SAVES).sort(), CONFIG_SECTION_KEYS);
});

for (const [key, save] of Object.entries(STAMPED_SAVES)) {
  // MESITA-5979: written blind, a save would land over whatever another admin
  // just saved. No stamp is the stamp-required 409, and nothing is written.
  Deno.test(`${key}: a save with no expectedUpdatedAt is 409 stamp-required and writes nothing`, async () => {
    const row = seedRow();
    const admin = fakeAdmin(row);
    const before = structuredClone(row);
    for (const missing of [{}, { expectedUpdatedAt: null }, { expectedUpdatedAt: "" }, { expectedUpdatedAt: undefined }]) {
      const res = await writeConfigSection(
        { admin, userId: USER, body: { ...save, ...missing } },
        key,
      );
      const refused = await body(res);
      assertEquals(res.status, 409, `${key} answered ${res.status} to ${JSON.stringify(missing)}: ${JSON.stringify(refused)}`);
      assertEquals([refused.ok, refused.code], [false, "config_conflict"]);
      assertStringIncludes(String(refused.error), "expectedUpdatedAt is required");
      assertEquals(row, before, `${key} wrote with ${JSON.stringify(missing)}`);
    }
  });

  Deno.test(`${key}: a stamp that is not a timestamp is 400 and writes nothing; the row's own stamp lands`, async () => {
    const row = seedRow();
    const admin = fakeAdmin(row);
    const before = structuredClone(row);
    for (
      const bad of [
        " ",
        "abc",
        "2026-09-09",
        "2026-09-09T00:00:00",
        "2026-02-30T00:00:00.000Z",
        "2026-09-09T25:00:00.000Z",
        ` ${STAMP}`,
        `${STAMP}; drop table app_config`,
        12,
        true,
        { at: STAMP },
      ]
    ) {
      const res = await writeConfigSection(
        { admin, userId: USER, body: { ...save, expectedUpdatedAt: bad } },
        key,
      );
      const refused = await body(res);
      assertEquals(res.status, 400, `${key} answered ${res.status} to ${JSON.stringify(bad)}: ${JSON.stringify(refused)}`);
      assertEquals(refused.ok, false);
      assertStringIncludes(String(refused.error), "expectedUpdatedAt");
      assertEquals(row, before, `${key} wrote on the stamp ${JSON.stringify(bad)}`);
    }
    // A stale stamp, well formed, is still the 409.
    const stale = await writeConfigSection(
      { admin, userId: USER, body: { ...save, expectedUpdatedAt: "2026-09-08T00:00:00.000Z" } },
      key,
    );
    assertEquals(stale.status, 409);
    assertEquals((await body(stale)).code, "config_conflict");
    assertEquals(row, before);
    // The current one lands.
    const ok = await writeConfigSection(
      { admin, userId: USER, body: { ...save, expectedUpdatedAt: STAMP } },
      key,
    );
    assertEquals(ok.status, 200, `${key}: ${await ok.clone().text()}`);
    assert(row.updated_at !== STAMP, "the save did not move updatedAt");
  });
}

Deno.test("the stamp check takes updated_at as Postgres and the console hand it back", () => {
  for (
    const good of [
      "2026-12-04T10:00:00.123456+00:00",
      "2026-12-04T10:00:00+00:00",
      "2026-12-04T10:00:00.000Z",
      "2026-12-04 10:00:00.123456+00",
      "2024-02-29T23:59:59.9-06:00",
    ]
  ) {
    assert(isIsoTimestamp(good), `${good} was refused`);
  }
  for (const bad of ["", " ", "abc", "2026-12-04", "2026-12-04T10:00:00", "2025-02-29T00:00:00Z", "2026-13-01T00:00:00Z"]) {
    assert(!isIsoTimestamp(bad), `${JSON.stringify(bad)} was taken`);
  }
});

Deno.test("the door itself refuses a stamp that is not a timestamp before any write", async () => {
  const row = seedRow();
  const before = structuredClone(row);
  const res = await writeAppConfig(
    fakeAdmin(row),
    { feature_flags: { genesis_onboard: true } },
    "feature_flags, updated_at",
    "feature_flags_update",
    { expectedUpdatedAt: "abc" },
  );
  assert(!res.ok);
  assertEquals(res.response.status, 400);
  assertEquals(row, before);
});

// ── MESITA-5588: the likes ranking parameters are saved or refused, and the
// Social box's latestEvents save and theirs never erase each other ──────────

Deno.test("discovery: valid likes parameters land, an out-of-range one is 400 and writes nothing, latestEvents is untouched", async () => {
  const row = seedRow();
  row.discovery_config = { social: { latestEvents: 30 } };
  const admin = fakeAdmin(row);
  const save = (social: Row) =>
    writeConfigSection(
      { admin, userId: USER, body: { config: { social }, expectedUpdatedAt: row.updated_at } },
      "discovery",
    );

  const ok = await save({ halfLifeHours: 24, followerCap: 5000, unknownFollowers: 50 });
  assertEquals(ok.status, 200);
  const landed = { latestEvents: 30, halfLifeHours: 24, followerCap: 5000, unknownFollowers: 50 };
  assertEquals((row.discovery_config as Row).social, landed);
  assertEquals(((await body(ok)).config as Row).social, landed);

  for (
    const [bad, key] of [
      [{ halfLifeHours: 0 }, "halfLifeHours"],
      [{ followerCap: 10_000_001 }, "followerCap"],
      [{ unknownFollowers: -1 }, "unknownFollowers"],
      [{ halfLifeHours: 12, followerCap: "lots" }, "followerCap"],
    ] as Array<[Row, string]>
  ) {
    const res = await save(bad);
    assertEquals(res.status, 400);
    assertStringIncludes(String((await body(res)).error), `social.${key}`);
    assertEquals((row.discovery_config as Row).social, landed);
  }

  // The Social box as it is today sends latestEvents alone: the three stay.
  const box = await save({ latestEvents: 80 });
  assertEquals(box.status, 200);
  assertEquals((row.discovery_config as Row).social, { ...landed, latestEvents: 80 });
});

// ── MESITA-5614: a Pay Bill grace under the floor is refused, never stored ──

Deno.test("money: a grace under the floor is 400 and writes nothing; the floor, the defaults and the ceiling save", async () => {
  const row = seedRow();
  const admin = fakeAdmin(row);
  const save = (config: Row) =>
    writeConfigSection({ admin, userId: USER, body: { config, expectedUpdatedAt: row.updated_at } }, "money");

  const read = await body(await readConfigSection(admin, "money"));
  const { min, max } = (read.limits as Record<string, { min: number; max: number }>).guest_grace_seconds;
  // Two 5-second polls are 10 seconds: nothing that short can be saved.
  assert(min > 10, `the grace floor is ${min}, not longer than two bill polls`);

  for (const key of ["guest_grace_seconds", "waiter_grace_seconds"]) {
    for (const under of [5, 10, min - 1]) {
      const res = await save({ [key]: under });
      assertEquals(res.status, 400, `${key} ${under} was not refused`);
      const error = String((await body(res)).error);
      assertStringIncludes(error, `${key} must be an integer ${min}-${max}`);
      // The sentence names the floor (MESITA-5823).
      assertStringIncludes(error, `${min} seconds is the floor`);
      // A refused key takes the keys beside it down with it.
      assertEquals((await save({ buying_paused: true, [key]: under })).status, 400);
    }
  }
  assertEquals(row, seedRow(), "a refused save wrote to the row");

  for (const [guest, waiter] of [[min, min], [30, 15], [180, 60], [max, max]]) {
    const res = await save({ guest_grace_seconds: guest, waiter_grace_seconds: waiter });
    assertEquals(res.status, 200, `${guest}/${waiter} was refused: ${await res.clone().text()}`);
    assertEquals(row.money_config, { guest_grace_seconds: guest, waiter_grace_seconds: waiter });
  }
});
