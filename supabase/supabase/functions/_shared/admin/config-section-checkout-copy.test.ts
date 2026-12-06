// _shared/admin/config-section-checkout-copy.test.ts — the `checkout_copy`
// section (MESITA-5600): what the validator refuses, what a missing line
// reads, what a save leaves alone, two saves that race, and that the offer's
// reader carries the same lines.

import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  CHECKOUT_COPY_DEFAULTS,
  CHECKOUT_COPY_MAX_CHARS,
  checkoutCopyFrom,
  guestCheckoutCopy,
  validateCheckoutCopyChanges,
} from "../wallet/checkout-copy.ts";
import { moneyConfigFrom, readMoneyConfig, readPlaceNoRefund } from "../wallet/money-config.ts";
import { moneySectionFrom } from "./config-section-money.ts";
import { readConfigSection, writeConfigSection } from "./config-sections.ts";

type Row = Record<string, unknown>;
const USER = "11111111-2222-3333-4444-555555555555";

/** The row's nth updated_at: a real timestamp, as Postgres stamps it. A stamp
 *  that is not one never reaches the write (MESITA-5631). */
const stamp = (n: number) => `2026-12-04T10:00:${String(n).padStart(2, "0")}.000Z`;

/** The one app_config chain, with a real `where updated_at = $expected`: a
 *  filter that does not match writes nothing. `beforeWrite` runs between a
 *  handler's read and its write, where a racing save lands. */
function fakeAdmin(row: Row, hooks: { beforeWrite?: () => void; readError?: string } = {}): SupabaseClient {
  let writes = 0;
  const pick = (columns: string): Row => {
    const out: Row = {};
    for (const c of columns.split(",").map((s) => s.trim())) out[c] = structuredClone(row[c]);
    return out;
  };
  return {
    from() {
      return {
        select: (columns: string) => ({
          eq: () => ({
            maybeSingle: () =>
              Promise.resolve(
                hooks.readError ? { data: null, error: { message: hooks.readError } } : { data: pick(columns), error: null },
              ),
          }),
        }),
        update: (patch: Row) => {
          const filters: Array<[string, unknown]> = [];
          const land = () => {
            hooks.beforeWrite?.();
            const match = filters.every(([c, v]) => c === "id" || row[c] === v);
            if (match) Object.assign(row, patch, { updated_at: stamp(++writes) });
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

/** A save from a page that loaded the row at stamp(0), as the console's
 *  always does: every save carries the stamp it loaded (MESITA-5979). A case
 *  that sends another, or none, names its own `expectedUpdatedAt`. */
const save = (admin: SupabaseClient, body: Row) =>
  writeConfigSection(
    { admin, userId: USER, body: { section: "checkout_copy", expectedUpdatedAt: stamp(0), ...body } },
    "checkout_copy",
  );

const LAWYER = {
  no_refund: { en: "All sales are final. Credits cannot be refunded.", es: "Todas las ventas son finales. Los créditos no se reembolsan." },
  invoice: { en: "For an invoice, ask the restaurant.", es: "Para tu factura, pídela al restaurante." },
  staff_refund: { en: "Mesita makes voucher refunds.", es: "Mesita hace los reembolsos de vouchers." },
  place_no_refund: { en: "Payments to Mesita are final.", es: "Los pagos a Mesita son definitivos." },
};

// ── The validator ───────────────────────────────────────────────────────────

Deno.test("checkout_copy: valid copy passes through, trimmed", () => {
  assertEquals(validateCheckoutCopyChanges(LAWYER), { ok: true, changes: LAWYER });
  assertEquals(
    validateCheckoutCopyChanges({ invoice: { es: "  ¿Factura? Pídela al restaurante.  " } }),
    { ok: true, changes: { invoice: { es: "¿Factura? Pídela al restaurante." } } },
  );
  // Exactly at the bound, counted in characters, not UTF-16 units.
  const atMax = "ñ".repeat(CHECKOUT_COPY_MAX_CHARS);
  assertEquals(validateCheckoutCopyChanges({ no_refund: { es: atMax } }), { ok: true, changes: { no_refund: { es: atMax } } });
  const emoji = "🙂".repeat(CHECKOUT_COPY_MAX_CHARS);
  assertEquals(validateCheckoutCopyChanges({ no_refund: { en: emoji } }).ok, true);
  // Nothing sent, nothing changed.
  assertEquals(validateCheckoutCopyChanges({}), { ok: true, changes: {} });
  assertEquals(validateCheckoutCopyChanges({ invoice: {} }), { ok: true, changes: {} });
});

Deno.test("checkout_copy: a line or language the section does not own is ignored", () => {
  assertEquals(
    validateCheckoutCopyChanges({ footer: { en: "x" }, buying_paused: true, invoice: { en: "Ask the restaurant.", fr: "Demandez." } }),
    { ok: true, changes: { invoice: { en: "Ask the restaurant." } } },
  );
});

Deno.test("checkout_copy: empty, over-long or non-text copy is refused by name, never coerced", () => {
  const tooLong = "a".repeat(CHECKOUT_COPY_MAX_CHARS + 1);
  const refused: Array<[unknown, string]> = [
    [null, "config must be an object"],
    [[], "config must be an object"],
    ["No refunds", "config must be an object"],
    [{ no_refund: "No refunds" }, "no_refund must be an object of en and es"],
    [{ invoice: null }, "invoice must be an object of en and es"],
    [{ invoice: ["a", "b"] }, "invoice must be an object of en and es"],
    [{ no_refund: { en: "" } }, "no_refund.en must not be empty"],
    [{ no_refund: { es: "   " } }, "no_refund.es must not be empty"],
    [{ invoice: { en: null } }, "invoice.en must be text"],
    [{ invoice: { es: 12 } }, "invoice.es must be text"],
    [{ invoice: { en: tooLong } }, `invoice.en must be at most ${CHECKOUT_COPY_MAX_CHARS} characters`],
    [{ no_refund: { es: tooLong } }, `no_refund.es must be at most ${CHECKOUT_COPY_MAX_CHARS} characters`],
    [{ no_refund: { en: "No refunds.\nNone." } }, "no_refund.en must be one line"],
    // One bad line refuses the whole save, the good line with it.
    [{ invoice: { en: "Ask the restaurant." }, no_refund: { en: "" } }, "no_refund.en must not be empty"],
  ];
  for (const [sent, message] of refused) {
    const r = validateCheckoutCopyChanges(sent);
    assertEquals(r.ok, false, `accepted ${JSON.stringify(sent)}`);
    if (!r.ok) assertStringIncludes(r.error, message);
  }
});

// ── Characters nobody sees (MESITA-5653) ────────────────────────────────────
// The line states the refund rule. A control, a bidi control or a zero-width
// character in it could print the sentence in another order than the admin
// typed, or carry text no one reads. Written as code points so this file
// holds none of them itself.

const at = (...points: number[]) => String.fromCodePoint(...points);
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Every C0 and C1 control, DEL and the two line separators. */
const CONTROLS = [...range(0x00, 0x1f), ...range(0x7f, 0x9f), 0x2028, 0x2029];
/** The bidi controls, the zero-width characters, and (MESITA-5887) the rest
 *  of the invisible ones: the tag block whole, the soft hyphen, the invisible
 *  operators, the interlinear annotation marks, the Mongolian vowel separator
 *  and the Hangul fillers. */
const HIDDEN = [
  ...range(0x202a, 0x202e), ...range(0x2066, 0x2069), 0x200e, 0x200f, 0x061c, ...range(0x200b, 0x200d), 0x2060, 0xfeff,
  ...range(0xe0000, 0xe007f), 0x00ad, ...range(0x2061, 0x2064), ...range(0xfff9, 0xfffb), 0x180e, 0x115f, 0x1160, 0x3164, 0xffa0,
];
const point = (c: number) => `U+${c.toString(16).toUpperCase().padStart(4, "0")}`;

Deno.test("checkout_copy: a control, bidi or invisible character inside a line is refused, each one, and the hidden one by name", () => {
  for (const [points, message] of [[CONTROLS, "must be one line"], [HIDDEN, "must not hold invisible or text-direction characters"]] as const) {
    for (const c of points) {
      // Inside the text: the trim never reaches it.
      const r = validateCheckoutCopyChanges({ no_refund: { en: `No${at(c)}refunds.` } });
      assertEquals(r.ok, false, `accepted ${point(c)}`);
      if (!r.ok) assertStringIncludes(r.error, `no_refund.en ${message}`, point(c));
      if (!r.ok && points === HIDDEN) assertStringIncludes(r.error, `it holds ${point(c)}, `, point(c));
    }
  }
  // Every format character (Cf) is refused, not only the ones listed: the
  // allow-list is empty.
  for (let c = 0; c <= 0x10ffff; c++) {
    if (c >= 0xd800 && c <= 0xdfff) continue;
    if (!/^\p{Cf}$/u.test(at(c))) continue;
    const r = validateCheckoutCopyChanges({ invoice: { es: `Pide${at(c)} factura.` } });
    assertEquals(r.ok, false, `accepted ${point(c)}`);
  }
  // An emoji joined with ZWJ is refused, and the sentence says so.
  const family = validateCheckoutCopyChanges({ invoice: { en: `Ask us ${at(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467)}` } });
  assertEquals(family.ok, false);
  if (!family.ok) assertStringIncludes(family.error, "an emoji joined with ZWJ is refused");
  // The three the issue names, where an attacker would put them: the override
  // first, so the sentence prints backwards.
  for (const text of [`Credits are refundable${at(0x85)}not.`, `${at(0x202e)}.elbadnufer era stiderC`, `Credits are not${at(0x200b)} refundable.`]) {
    assertEquals(validateCheckoutCopyChanges({ no_refund: { es: text } }).ok, false);
  }
});

Deno.test("checkout_copy: ordinary Spanish and English punctuation, accents and symbols still pass", () => {
  const plain = [
    "¿Necesitas factura? ¡Pídela directamente al restaurante!",
    "Los créditos no son reembolsables: ni en efectivo, ni a tu tarjeta (art. 5º).",
    "Año, pingüino, señor, mañana; «comillas», “curvas” y ‘simples’ — raya, – guion, … puntos.",
    "All sales are final. Credits can't be refunded — see Terms §4, 100% of the time.",
    "Precio: $1,000.00 MXN · US$50 · 50 € · 10 % · n.º 3 · ½ · © Mesita®",
    // A no-break space and an emoji are visible text, not controls.
    `Sin${at(0xa0)}reembolsos 🙂`,
  ];
  for (const text of plain) {
    assertEquals(validateCheckoutCopyChanges({ invoice: { es: text } }), { ok: true, changes: { invoice: { es: text } } }, text);
  }
});

Deno.test("checkout_copy: a save holding U+0085, U+202E or U+200B is a 400 that writes nothing; plain Spanish lands", async () => {
  const row: Row = { money_config: { buying_paused: true, checkout_copy: LAWYER }, updated_at: stamp(0), updated_by: null };
  const before = structuredClone(row);
  const admin = fakeAdmin(row);
  for (const [c, message] of [[0x85, "must be one line"], [0x202e, "must not hold invisible"], [0x200b, "must not hold invisible"]] as const) {
    // A good line beside the bad one: the whole save is refused.
    const res = await save(admin, { config: { invoice: { en: "Ask the restaurant." }, no_refund: { es: `Sin${at(c)} reembolsos.` } } });
    assertEquals(res.status, 400);
    const body = await res.json();
    assertEquals(body.ok, false);
    assertStringIncludes(body.error, `no_refund.es ${message}`);
  }
  assertEquals(row, before, "a refused save wrote");

  const es = "¿Necesitas factura? ¡Pídela al restaurante! Los créditos no son reembolsables.";
  const res = await save(admin, { config: { invoice: { es } } });
  assertEquals(res.status, 200);
  assertEquals((await res.json()).config.invoice.es, es);
  assertEquals((await readMoneyConfig(admin)).checkout_copy.invoice.es, es);
});

Deno.test("checkout_copy: a stored line holding such a character reads its default, and a save does not write it back", async () => {
  const bad = `${at(0x202e)}.dednufer era stiderC`;
  const stored = { no_refund: { en: bad, es: LAWYER.no_refund.es }, invoice: { en: `Ask${at(0x200b)} us.` } };
  assertEquals(checkoutCopyFrom(stored), {
    no_refund: { en: CHECKOUT_COPY_DEFAULTS.no_refund.en, es: LAWYER.no_refund.es },
    invoice: CHECKOUT_COPY_DEFAULTS.invoice,
    staff_refund: CHECKOUT_COPY_DEFAULTS.staff_refund,
    place_no_refund: CHECKOUT_COPY_DEFAULTS.place_no_refund,
  });
  // The guest's offer never carries it either.
  assertEquals(moneyConfigFrom({ checkout_copy: stored }).checkout_copy.no_refund.en, CHECKOUT_COPY_DEFAULTS.no_refund.en);
  const row: Row = { money_config: { checkout_copy: stored }, updated_at: stamp(0), updated_by: null };
  const res = await save(fakeAdmin(row), { config: { invoice: { es: LAWYER.invoice.es } } });
  assertEquals(res.status, 200);
  assertEquals(row.money_config, { checkout_copy: { no_refund: { es: LAWYER.no_refund.es }, invoice: { es: LAWYER.invoice.es } } });
});

// ── What the section reads ──────────────────────────────────────────────────

Deno.test("checkout_copy: today's wording is the default, and a missing or bad line reads it", async () => {
  assertEquals(CHECKOUT_COPY_DEFAULTS.invoice.en, "Need an invoice? Ask the restaurant directly.");
  for (const stored of [null, undefined, {}, "x", [], { no_refund: "x", invoice: { en: "", es: 4 } }, { invoice: { en: "a".repeat(301) } }]) {
    assertEquals(checkoutCopyFrom(stored), CHECKOUT_COPY_DEFAULTS, `stored ${JSON.stringify(stored)}`);
  }
  // One line saved: it reads as saved, the other three read their defaults.
  assertEquals(checkoutCopyFrom({ invoice: { es: LAWYER.invoice.es } }), {
    no_refund: CHECKOUT_COPY_DEFAULTS.no_refund,
    invoice: { en: CHECKOUT_COPY_DEFAULTS.invoice.en, es: LAWYER.invoice.es },
    staff_refund: CHECKOUT_COPY_DEFAULTS.staff_refund,
    place_no_refund: CHECKOUT_COPY_DEFAULTS.place_no_refund,
  });
  // The defaults are not handed out by reference.
  checkoutCopyFrom(null).invoice.en = "changed";
  assertEquals(CHECKOUT_COPY_DEFAULTS.invoice.en, "Need an invoice? Ask the restaurant directly.");

  const res = await readConfigSection(fakeAdmin({ money_config: null, updated_at: stamp(0) }), "checkout_copy");
  assertEquals(res.status, 200);
  assertEquals(await res.json(), {
    ok: true,
    config: CHECKOUT_COPY_DEFAULTS,
    maxChars: CHECKOUT_COPY_MAX_CHARS,
    updatedAt: stamp(0),
  });
});

// ── What the offer carries (consumer-vouchers-list) ─────────────────────────

Deno.test("checkout_copy: the offer's reader carries the saved lines, and the defaults with nothing stored", async () => {
  assertEquals(moneyConfigFrom(null).checkout_copy, CHECKOUT_COPY_DEFAULTS);
  assertEquals(moneyConfigFrom({ buying_paused: true }).checkout_copy, CHECKOUT_COPY_DEFAULTS);
  assertEquals(moneyConfigFrom({ checkout_copy: LAWYER }).checkout_copy, LAWYER);

  const stored = await readMoneyConfig(fakeAdmin({ money_config: { checkout_copy: LAWYER } }));
  assertEquals(stored.checkout_copy, LAWYER);
  const empty = await readMoneyConfig(fakeAdmin({ money_config: null }));
  assertEquals(empty.checkout_copy, CHECKOUT_COPY_DEFAULTS);
  // A failed read still hands the page its two lines.
  const failed = await readMoneyConfig(fakeAdmin({}, { readError: "boom" }));
  assertEquals(failed.checkout_copy, CHECKOUT_COPY_DEFAULTS);
});

// ── What a save writes ──────────────────────────────────────────────────────

Deno.test("checkout_copy: the guest's offer carries the two checkout lines, never the owner's refund line", () => {
  const copy = moneyConfigFrom({ checkout_copy: LAWYER }).checkout_copy;
  assertEquals(guestCheckoutCopy(copy), { no_refund: LAWYER.no_refund, invoice: LAWYER.invoice });
});

Deno.test("checkout_copy: what the admin saves is what the offer's reader returns", async () => {
  const row: Row = { money_config: null, updated_at: stamp(0), updated_by: null };
  const admin = fakeAdmin(row);
  const res = await save(admin, { config: LAWYER });
  assertEquals(res.status, 200);
  const payload = await res.json();
  assertEquals(payload.config, LAWYER);
  assertEquals(payload.updatedAt, stamp(1));
  assertEquals(row.updated_by, USER);
  assertEquals((await readMoneyConfig(admin)).checkout_copy, LAWYER);
});

Deno.test("checkout_copy: a save leaves every other key of money_config, and the money section, as they were", async () => {
  const before = { buying_paused: true, sending_live: true, settle_rows: 20, express_wallets: ["apple_pay"], guest_grace_seconds: 30, collect_fee: true };
  const row: Row = { money_config: structuredClone(before), updated_at: stamp(0), updated_by: null };
  const moneyBefore = moneySectionFrom(row.money_config);
  const res = await save(fakeAdmin(row), {
    // buying_paused is the money section's: ignored here.
    config: { invoice: { es: LAWYER.invoice.es }, buying_paused: false },
  });
  assertEquals(res.status, 200);
  // Only the sent line is stored; the three unsaved lines stay absent and
  // keep reading their defaults.
  assertEquals(row.money_config, { ...before, checkout_copy: { invoice: { es: LAWYER.invoice.es } } });
  assertEquals(moneySectionFrom(row.money_config), moneyBefore);
  const wallet = moneyConfigFrom(row.money_config);
  assertEquals([wallet.buying_paused, wallet.sending_live, wallet.collect_fee], [true, true, true]);
});

Deno.test("checkout_copy: a later save keeps the lines an earlier one stored", async () => {
  const row: Row = { money_config: { checkout_copy: { no_refund: { en: LAWYER.no_refund.en }, junk: { en: "x" } } }, updated_at: stamp(0), updated_by: null };
  const res = await save(fakeAdmin(row), { config: { no_refund: { es: LAWYER.no_refund.es }, invoice: { en: LAWYER.invoice.en } } });
  assertEquals(res.status, 200);
  // A key that is not a line is not written back.
  assertEquals(row.money_config, {
    checkout_copy: { no_refund: { en: LAWYER.no_refund.en, es: LAWYER.no_refund.es }, invoice: { en: LAWYER.invoice.en } },
  });
});

Deno.test("checkout_copy: a money save keeps the stored copy", async () => {
  const row: Row = { money_config: { checkout_copy: LAWYER }, updated_at: stamp(0), updated_by: null };
  const res = await writeConfigSection(
    { admin: fakeAdmin(row), userId: USER, body: { section: "money", config: { buying_paused: true }, expectedUpdatedAt: stamp(0) } },
    "money",
  );
  assertEquals(res.status, 200);
  assertEquals(row.money_config, { checkout_copy: LAWYER, buying_paused: true });
});

Deno.test("checkout_copy: a refused save writes nothing", async () => {
  const row: Row = { money_config: { buying_paused: true, checkout_copy: LAWYER }, updated_at: stamp(0), updated_by: null };
  const before = structuredClone(row);
  for (const config of [{ no_refund: { en: "" } }, { invoice: { es: "a".repeat(CHECKOUT_COPY_MAX_CHARS + 1) } }, { invoice: "x" }, "x"]) {
    const res = await save(fakeAdmin(row), { config });
    assertEquals(res.status, 400);
    assertEquals((await res.json()).ok, false);
  }
  assertEquals(row, before);
});

Deno.test("checkout_copy: a save with no expectedUpdatedAt is 409 stamp-required and writes nothing (MESITA-5979)", async () => {
  const row: Row = { money_config: { buying_paused: true, checkout_copy: LAWYER }, updated_at: stamp(0), updated_by: null };
  const before = structuredClone(row);
  for (const missing of [undefined, null, ""]) {
    const res = await save(fakeAdmin(row), { config: { invoice: { en: "Ask us." } }, expectedUpdatedAt: missing });
    assertEquals(res.status, 409, String(missing));
    const body = await res.json();
    assertEquals(body.code, "config_conflict");
    assertStringIncludes(body.error, "expectedUpdatedAt is required");
  }
  assertEquals(row, before);
});

// ── Two saves at once ───────────────────────────────────────────────────────

Deno.test("checkout_copy: a money save that lands between this save's read and write is not overwritten", async () => {
  const row: Row = { money_config: { buying_paused: false }, updated_at: stamp(0), updated_by: null };
  // Someone pauses buying after this handler read the blob and before it
  // wrote. Without the condition on updated_at the copy save would write its
  // stale blob back and un-pause buying.
  let raced = false;
  const admin = fakeAdmin(row, {
    beforeWrite: () => {
      if (raced) return;
      raced = true;
      row.money_config = { buying_paused: true };
      row.updated_at = stamp(59);
    },
  });
  const res = await save(admin, { config: { invoice: { en: LAWYER.invoice.en } } });
  assertEquals(res.status, 409);
  assertEquals((await res.json()).code, "config_conflict");
  assertEquals(row.money_config, { buying_paused: true }, "the racing save was overwritten");
  // The retry, from the reloaded page.
  const retry = await save(admin, { config: { invoice: { en: LAWYER.invoice.en } }, expectedUpdatedAt: stamp(59) });
  assertEquals(retry.status, 200);
  assertEquals(row.money_config, { buying_paused: true, checkout_copy: { invoice: { en: LAWYER.invoice.en } } });
});

Deno.test("checkout_copy: a copy save and a money save fired together, one lands and one is told to reload", async () => {
  const row: Row = { money_config: { sending_live: true }, updated_at: stamp(0), updated_by: null };
  const admin = fakeAdmin(row);
  const [a, b] = await Promise.all([
    save(admin, { config: { no_refund: { en: LAWYER.no_refund.en } } }),
    writeConfigSection({ admin, userId: USER, body: { section: "money", config: { buying_paused: true }, expectedUpdatedAt: stamp(0) } }, "money"),
  ]);
  assertEquals([a.status, b.status].sort(), [200, 409]);
  const stored = row.money_config as Row;
  assertEquals(stored.sending_live, true);
  // Exactly one of the two landed; neither erased the other's key by writing
  // a stale blob over it.
  assertEquals(Number("checkout_copy" in stored) + Number("buying_paused" in stored), 1);
});

Deno.test("checkout_copy: a stale page's expectedUpdatedAt is refused, a fresh one lands", async () => {
  const row: Row = { money_config: null, updated_at: stamp(0), updated_by: null };
  const admin = fakeAdmin(row);
  const first = await save(admin, { config: { invoice: { en: "First." } }, expectedUpdatedAt: stamp(0) });
  assertEquals(first.status, 200);
  const stale = await save(admin, { config: { invoice: { en: "Stale." } }, expectedUpdatedAt: stamp(0) });
  assertEquals(stale.status, 409);
  assertEquals(checkoutCopyFrom((row.money_config as Row).checkout_copy).invoice.en, "First.");
  const fresh = await save(admin, { config: { invoice: { en: "Fresh." } }, expectedUpdatedAt: (await first.json()).updatedAt });
  assertEquals(fresh.status, 200);
  assertEquals(checkoutCopyFrom((row.money_config as Row).checkout_copy).invoice.en, "Fresh.");
  const bad = await save(admin, { config: {}, expectedUpdatedAt: 12 });
  assertEquals(bad.status, 400);
});

// ── The line for what a place pays Mesita (MESITA-5670) ─────────────────────

Deno.test("place_no_refund: the default does not promise less than the code refunds", () => {
  // A paid add that fails, or whose place already exists, is refunded in full
  // (refundRow): the default speaks only of after the place is added.
  assertEquals(CHECKOUT_COPY_DEFAULTS.place_no_refund, {
    en: "No refunds once the place is added or the plan starts.",
    es: "No hay reembolsos una vez agregado el lugar o iniciado el plan.",
  });
});

Deno.test("place_no_refund: empty, over-long, multi-line or hidden-character text is refused by name", () => {
  const refused: Array<[unknown, string]> = [
    [{ place_no_refund: "x" }, "place_no_refund must be an object of en and es"],
    [{ place_no_refund: { en: "" } }, "place_no_refund.en must not be empty"],
    [{ place_no_refund: { es: "  " } }, "place_no_refund.es must not be empty"],
    [{ place_no_refund: { es: 3 } }, "place_no_refund.es must be text"],
    [
      { place_no_refund: { en: "a".repeat(CHECKOUT_COPY_MAX_CHARS + 1) } },
      `place_no_refund.en must be at most ${CHECKOUT_COPY_MAX_CHARS} characters`,
    ],
    [{ place_no_refund: { en: "No refunds.\nNone." } }, "place_no_refund.en must be one line"],
    [{ place_no_refund: { es: `Sin${at(0x202e)} reembolsos.` } }, "place_no_refund.es must not hold invisible"],
  ];
  for (const [sent, message] of refused) {
    const r = validateCheckoutCopyChanges(sent);
    assertEquals(r.ok, false, `accepted ${JSON.stringify(sent)}`);
    if (!r.ok) assertStringIncludes(r.error, message);
  }
});

Deno.test("place_no_refund: admin-config-get answers it; a save of it leaves the other lines and money_config as stored", async () => {
  const others = { no_refund: LAWYER.no_refund, invoice: LAWYER.invoice, staff_refund: LAWYER.staff_refund };
  const before = { buying_paused: true, sending_live: true, collect_fee: true, guest_pay_window_minutes: 10 };
  const row: Row = {
    money_config: { ...structuredClone(before), checkout_copy: structuredClone(others) },
    updated_at: stamp(0),
    updated_by: null,
  };
  const admin = fakeAdmin(row);

  const got = await readConfigSection(admin, "checkout_copy");
  assertEquals((await got.json()).config.place_no_refund, CHECKOUT_COPY_DEFAULTS.place_no_refund);

  const res = await save(admin, { config: { place_no_refund: { es: LAWYER.place_no_refund.es } } });
  assertEquals(res.status, 200);
  assertEquals((await res.json()).config.place_no_refund, {
    en: CHECKOUT_COPY_DEFAULTS.place_no_refund.en,
    es: LAWYER.place_no_refund.es,
  });
  assertEquals(row.money_config, { ...before, checkout_copy: { ...others, place_no_refund: { es: LAWYER.place_no_refund.es } } });

  // A refused save of it writes nothing, the good line beside it included.
  const stored = structuredClone(row);
  const bad = await save(admin, { config: { invoice: { en: "Ask us." }, place_no_refund: { en: "" } } });
  assertEquals(bad.status, 400);
  assertStringIncludes((await bad.json()).error, "place_no_refund.en must not be empty");
  assertEquals(row, stored);
});

Deno.test("place_no_refund: the place-create and Premier reads answer it in both languages, the default with nothing stored or a failed read", async () => {
  assertEquals(await readPlaceNoRefund(fakeAdmin({ money_config: { checkout_copy: LAWYER } })), LAWYER.place_no_refund);
  assertEquals(await readPlaceNoRefund(fakeAdmin({ money_config: null })), CHECKOUT_COPY_DEFAULTS.place_no_refund);
  assertEquals(
    await readPlaceNoRefund(fakeAdmin({ money_config: { checkout_copy: { place_no_refund: { en: "", es: LAWYER.place_no_refund.es } } } })),
    { en: CHECKOUT_COPY_DEFAULTS.place_no_refund.en, es: LAWYER.place_no_refund.es },
  );
  assertEquals(await readPlaceNoRefund(fakeAdmin({}, { readError: "boom" })), CHECKOUT_COPY_DEFAULTS.place_no_refund);
  // The guest's Buy Credits offer never carries it.
  assertEquals(Object.keys(guestCheckoutCopy(moneyConfigFrom({ checkout_copy: LAWYER }).checkout_copy)).sort(), ["invoice", "no_refund"]);
});

Deno.test("place_no_refund: two saves of different lines fired together, one lands and one is told to reload", async () => {
  const row: Row = { money_config: { checkout_copy: { invoice: LAWYER.invoice } }, updated_at: stamp(0), updated_by: null };
  const admin = fakeAdmin(row);
  const [a, b] = await Promise.all([
    save(admin, { config: { place_no_refund: { en: LAWYER.place_no_refund.en } } }),
    save(admin, { config: { no_refund: { en: LAWYER.no_refund.en } } }),
  ]);
  assertEquals([a.status, b.status].sort(), [200, 409]);
  const copy = (row.money_config as Row).checkout_copy as Row;
  // The invoice line survives either way; exactly one of the two landed.
  assertEquals(copy.invoice, LAWYER.invoice);
  assertEquals(Number("place_no_refund" in copy) + Number("no_refund" in copy), 1);
});
