// WHAT THESE TESTS PREVENT (MESITA-5653): the checkout copy card saves the
// sentence that states the refund rule, for every place. Ways it could write
// the wrong thing, or lose one, with nothing failing a type check:
//
//   · a box the admin did not touch rides along in the payload, and writes a
//     stale line over one another admin saved a minute ago;
//   · a save on a stale stamp is sent again by the card without anyone
//     reading what is stored now;
//   · a 409 throws away the lawyer's text the admin had pasted;
//   · a refusal lands under the wrong box, or nowhere.
//
// `server` stands in for admin-config-get / admin-config-update section
// `checkout_copy`: a per-line merge that trims, refuses an empty line by
// name, refuses a stale `expectedUpdatedAt` with 409 `config_conflict`, and
// stamps every write. The characters a line refuses are the server's rule,
// pinned where it lives (_shared/admin/config-section-checkout-copy.test.ts).

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase-ef", () => ({ efInvoke: vi.fn() }));

import { efInvoke } from "@/lib/supabase-ef";
import { getCheckoutCopy, updateCheckoutCopy } from "./checkout-copy";
import { afterConflict, checkoutCopyChanges, copyLength, noStampRefusal, refusedField, type CheckoutCopy } from "./checkout-copy-rules";

const mockInvoke = vi.mocked(efInvoke);

const STORED: CheckoutCopy = {
  no_refund: { en: "Credits are not refundable.", es: "Los créditos no son reembolsables." },
  invoice: { en: "Need an invoice? Ask the restaurant directly.", es: "¿Necesitas factura? Pídela directamente al restaurante." },
  staff_refund: { en: "Voucher purchases are not refunded.", es: "Las compras de vouchers no se reembolsan." },
  place_no_refund: { en: "No refunds once the place is added or the plan starts.", es: "No hay reembolsos una vez agregado el lugar o iniciado el plan." },
};
const LAWYER_ES = "Todas las ventas son finales. Los créditos no se reembolsan.";

type Call = { fn: string; body: Record<string, unknown> };

function server(start: CheckoutCopy = STORED) {
  const state = { config: structuredClone(start), stamp: 0, writes: 0, calls: [] as Call[], getFails: false };
  const updatedAt = () => `stamp-${state.stamp}`;
  mockInvoke.mockImplementation(async (fn: string, raw: unknown) => {
    const body = raw as Record<string, unknown>;
    state.calls.push({ fn, body });
    if (fn === "admin-config-get") {
      if (state.getFails) return { ok: false, status: 500, code: null, fn, error: "money_config_read: boom", data: null } as never;
      return { ok: true, status: 200, data: { config: structuredClone(state.config), maxChars: 300, updatedAt: updatedAt() } } as never;
    }
    const sent = body.config as Record<string, Record<string, string>>;
    for (const [line, langs] of Object.entries(sent)) {
      for (const [lang, text] of Object.entries(langs)) {
        if (text.trim() === "") return { ok: false, status: 400, code: null, fn, error: `${line}.${lang} must not be empty`, data: null } as never;
      }
    }
    if (body.expectedUpdatedAt !== updatedAt()) {
      return { ok: false, status: 409, code: "config_conflict", fn, error: "config changed, reload", data: null } as never;
    }
    for (const [line, langs] of Object.entries(sent)) {
      for (const [lang, text] of Object.entries(langs)) (state.config as Record<string, Record<string, string>>)[line][lang] = text.trim();
    }
    state.stamp += 1;
    state.writes += 1;
    return { ok: true, status: 200, data: { config: structuredClone(state.config), maxChars: 300, updatedAt: updatedAt() } } as never;
  });
  return state;
}

const updates = (s: { calls: Call[] }) => s.calls.filter((c) => c.fn === "admin-config-update");

beforeEach(() => {
  mockInvoke.mockReset();
});

describe("checkout copy: what a save sends", () => {
  it("sends only the boxes that changed, as typed, and nothing for white space around a stored line", () => {
    const draft = structuredClone(STORED);
    expect(checkoutCopyChanges(draft, STORED)).toEqual({});
    draft.invoice.en = `  ${STORED.invoice.en} `;
    expect(checkoutCopyChanges(draft, STORED)).toEqual({});
    draft.no_refund.es = LAWYER_ES;
    draft.staff_refund.en = "";
    // The emptied box is sent, so the server refuses it by name.
    expect(checkoutCopyChanges(draft, STORED)).toEqual({ no_refund: { es: LAWYER_ES }, staff_refund: { en: "" } });
  });

  it("a valid edit saves that line only, on the stamp the card loaded", async () => {
    const s = server();
    const loaded = await getCheckoutCopy();
    if (!loaded.ok) throw new Error(loaded.error);
    expect(loaded).toMatchObject({ config: STORED, maxChars: 300, updatedAt: "stamp-0" });
    const draft = structuredClone(loaded.config);
    draft.no_refund.es = LAWYER_ES;
    const r = await updateCheckoutCopy(checkoutCopyChanges(draft, loaded.config), loaded.updatedAt);
    expect(r.ok).toBe(true);
    expect(updates(s)).toEqual([
      { fn: "admin-config-update", body: { section: "checkout_copy", config: { no_refund: { es: LAWYER_ES } }, expectedUpdatedAt: "stamp-0" } },
    ]);
    if (r.ok) expect([r.config.no_refund.es, r.updatedAt]).toEqual([LAWYER_ES, "stamp-1"]);
    expect(s.config).toEqual({ ...STORED, no_refund: { en: STORED.no_refund.en, es: LAWYER_ES } });
  });

  it("a key the section does not own never rides along, and an empty save calls nothing", async () => {
    const s = server();
    const r = await updateCheckoutCopy({ invoice: { en: "Ask the restaurant.", fr: "Demandez." }, buying_paused: true } as never, "stamp-0");
    expect(r.ok).toBe(true);
    expect(updates(s)[0].body.config).toEqual({ invoice: { en: "Ask the restaurant." } });
    const none = await updateCheckoutCopy({}, "stamp-1");
    expect(none).toMatchObject({ ok: false, error: "Nothing to save." });
    expect(updates(s)).toHaveLength(1);
  });

  it("a save with no stamp is refused before it is sent, so it never lands unguarded (MESITA-5887)", async () => {
    const s = server();
    for (const stamp of [null, "", "  "]) {
      expect(noStampRefusal(stamp)).toMatch(/^Nothing was saved: .*Reload/);
      const r = await updateCheckoutCopy({ no_refund: { es: LAWYER_ES } }, stamp);
      expect(r).toMatchObject({ ok: false, code: "no_stamp", error: noStampRefusal(stamp) });
    }
    expect(updates(s)).toHaveLength(0);
    expect(s.config).toEqual(STORED);
    expect(noStampRefusal("stamp-0")).toBeNull();
  });
});

describe("checkout copy: a refused save", () => {
  it("an empty line comes back as the server's sentence, under the box it names, and nothing is written", async () => {
    const s = server();
    const r = await updateCheckoutCopy({ invoice: { es: "   " }, no_refund: { en: "All sales are final." } }, "stamp-0");
    expect(r).toMatchObject({ ok: false, status: 400, error: "invoice.es must not be empty" });
    expect(s.writes).toBe(0);
    expect(s.config).toEqual(STORED);
    if (!r.ok) expect(refusedField(r.error)).toBe("invoice.es");
  });

  it("names the box of each line and language, and no box for a refusal about something else", () => {
    expect(refusedField("no_refund.en must be at most 300 characters")).toBe("no_refund.en");
    expect(refusedField("staff_refund.es must not hold invisible or text-direction characters")).toBe("staff_refund.es");
    // MESITA-5670: a refusal of the places' line lands under its own box, not no_refund's.
    expect(refusedField("place_no_refund.en must not be empty")).toBe("place_no_refund.en");
    expect(refusedField("invoice must be an object of en and es")).toBeNull();
    expect(refusedField("expectedUpdatedAt must be a timestamp")).toBeNull();
    expect(refusedField("no_refund.fr must be text")).toBeNull();
  });

  it("an answer without the lines is a failed load, never an empty card that could save", async () => {
    mockInvoke.mockResolvedValue({ ok: true, status: 200, data: { config: { no_refund: { en: "x" } }, updatedAt: "stamp-0" } } as never);
    expect(await getCheckoutCopy()).toMatchObject({ ok: false, error: "admin-config-get answered no checkout copy" });
  });
});

describe("checkout copy: a save on a stale stamp", () => {
  it("answers 409, writes nothing, says to reload, and is not sent a second time", async () => {
    const s = server();
    // Someone saved the Money card: the row's stamp moved, these lines did not.
    s.stamp = 4;
    const r = await updateCheckoutCopy({ no_refund: { es: LAWYER_ES } }, "stamp-0");
    expect(r).toMatchObject({ ok: false, code: "config_conflict", status: 409 });
    if (!r.ok) expect(r.error).toMatch(/Nothing was saved.*Reload/);
    expect(s.writes).toBe(0);
    expect(s.config).toEqual(STORED);
    // One update, then one read; never a second update on the fresh stamp.
    expect(s.calls.map((c) => c.fn)).toEqual(["admin-config-update", "admin-config-get"]);
    // The re-read hands back what is stored and the stamp the next save needs.
    if (!r.ok) expect(r.fresh).toEqual({ config: STORED, maxChars: 300, updatedAt: "stamp-4" });
  });

  it("after the re-read the admin's text is still in the box, and saving again lands it", async () => {
    const s = server();
    const draft = structuredClone(STORED);
    draft.no_refund.es = LAWYER_ES;
    // Another admin saved the English invoice line meanwhile.
    s.config.invoice.en = "For an invoice, ask the restaurant.";
    s.stamp = 1;
    const r = await updateCheckoutCopy(checkoutCopyChanges(draft, STORED), "stamp-0");
    if (r.ok || !r.fresh) throw new Error("expected a conflict with a fresh read");
    const next = afterConflict(draft, STORED, r.fresh.config);
    // The untouched box shows the other admin's line; the typed one is kept.
    expect(next.draft.invoice.en).toBe("For an invoice, ask the restaurant.");
    expect(next.draft.no_refund.es).toBe(LAWYER_ES);
    expect(next.moved).toEqual([]);
    // The second save sends the typed line only: the other admin's stays.
    const again = await updateCheckoutCopy(checkoutCopyChanges(next.draft, r.fresh.config), r.fresh.updatedAt);
    expect(again.ok).toBe(true);
    expect(updates(s)[1].body.config).toEqual({ no_refund: { es: LAWYER_ES } });
    expect(s.config.invoice.en).toBe("For an invoice, ask the restaurant.");
    expect(s.config.no_refund.es).toBe(LAWYER_ES);
  });

  it("a box both admins changed keeps the typed text and is flagged, so the stored line is shown before it is written over", () => {
    const draft = structuredClone(STORED);
    draft.no_refund.es = LAWYER_ES;
    draft.invoice.es = "Para tu factura, pídela al restaurante.";
    const fresh = structuredClone(STORED);
    fresh.no_refund.es = "No hay reembolsos.";
    // The other admin saved the very text this one typed: nothing to flag.
    fresh.invoice.es = "Para tu factura, pídela al restaurante.";
    const next = afterConflict(draft, STORED, fresh);
    expect(next.draft.no_refund.es).toBe(LAWYER_ES);
    expect(next.moved).toEqual(["no_refund.es"]);
    expect(checkoutCopyChanges(next.draft, fresh)).toEqual({ no_refund: { es: LAWYER_ES } });
  });

  it("when the re-read fails too, the refusal still says nothing was saved and to reload", async () => {
    const s = server();
    s.stamp = 2;
    s.getFails = true;
    const r = await updateCheckoutCopy({ no_refund: { es: LAWYER_ES } }, "stamp-0");
    expect(r).toMatchObject({ ok: false, code: "config_conflict", fresh: null });
    if (!r.ok) expect(r.error).toMatch(/Nothing was saved.*Reload, then save again/);
    expect(s.writes).toBe(0);
  });
});

describe("checkout copy: the length the card prints", () => {
  it("counts characters as the server does: code points, after trimming", () => {
    expect(copyLength("  ¿Factura?  ")).toBe(9);
    expect(copyLength("ñ".repeat(300))).toBe(300);
    expect(copyLength("🙂🙂")).toBe(2);
  });
});
