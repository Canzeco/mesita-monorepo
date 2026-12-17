// Money (MESITA-3303): the Vouchers tab wears the TestBand while Stripe is in
// test mode, sells only what the server lists, and formats cents without
// arithmetic. A legal/money guard under the MVP test rule, not a layout pin.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TEST_BAND_TEXT } from "../TestBand";
import { PlaceProfileI18nProvider, usePlaceProfileT } from "../../i18n";
import type { PlaceDetail, PlaceMoney } from "../../place-detail";
import { placeMoneyFrom } from "../../place-to-detail";
import { payGetAmounts, pesos, readyClock, VouchersPane } from "./vouchers";

const OFFER: PlaceMoney = {
  charges_enabled: true,
  mesita_pay: true,
  vouchers: { voucher_welcome: true, voucher_200: true, voucher_1000: true, voucher_5000: true },
  test_mode: true,
  currency: "mxn",
  // The two packs on sale since MESITA-6667: Small MX$200 +10%, Big MX$2,000 +20%.
  sell: ["voucher_200", "voucher_5000"],
  unavailable: { voucher_welcome: "used" },
  catalog: {
    voucher_200: { price_cents: 20000, bonus_cents: 2000, credit_cents: 22000, available_after_sec: 10800 },
    voucher_5000: { price_cents: 200000, bonus_cents: 40000, credit_cents: 240000, available_after_sec: 10800 },
  },
  balance: { available_cents: 22000, pending_cents: 10000, held_cents: 0, spendable_cents: 22000 },
};

// A server that still sells the retired Story key (MESITA-4641); every other line as OFFER.
const STALE_SELL: PlaceMoney = {
  ...OFFER,
  test_mode: false,
  // A stale server's retired key, outside the client's key type.
  sell: ["voucher_200", "voucher_5000", "voucher_story"] as unknown as PlaceMoney["sell"],
  unavailable: { voucher_welcome: "used" },
};

function render(money: PlaceMoney | undefined, onBuyVoucher?: () => void): string {
  return renderToStaticMarkup(<VouchersPane place={{ money, name: "Probe", photos: [] } as unknown as PlaceDetail} actions={onBuyVoucher ? { onBuyVoucher } : undefined} />);
}

describe("Vouchers tab", () => {
  // Stories are gone (MESITA-4641): no row even while the server still sells the key.
  it("never lists the retired Story voucher", () => {
    const html = renderToStaticMarkup(
      <VouchersPane
        place={{ money: STALE_SELL, name: "Probe", photos: [] } as unknown as PlaceDetail}
        actions={{ onBuyVoucher: () => {} }}
      />,
    );
    expect(html).not.toContain('data-voucher="voucher_story"');
    expect(row(html, "voucher_200")).not.toContain("data-voucher-locked");
  });

  // The button that takes money reads in the guest's language, and its
  // sentence carries both amounts in every language (MESITA-5650).
  it("the pay button reads in Spanish for a Spanish guest, with both amounts filled", () => {
    const live = { ...OFFER, test_mode: false };
    const pane = <VouchersPane place={{ money: live, name: "Probe", photos: [] } as unknown as PlaceDetail} actions={{ onBuyVoucher: () => {} }} />;
    // Big is picked on open (MESITA-6219, D7; Medium before MESITA-6667): the
    // button names its price (MESITA-6429), the card says what lands now and
    // in 3 hours.
    expect(renderToStaticMarkup(pane)).toContain("Get MX$2,000 right now");
    const spanish = renderToStaticMarkup(<PlaceProfileI18nProvider locale="es-MX">{pane}</PlaceProfileI18nProvider>);
    expect(spanish).toContain("Recibe MX$2,000 ahora");
    expect(spanish).toContain("Recibe MX$400 en 3 horas");
    expect(spanish).not.toContain("Get MX$");
    function Label() {
      return <>{usePlaceProfileT()("payGet", { pay: "MX$100", get: "MX$110" })}</>;
    }
    expect(renderToStaticMarkup(<Label />)).toBe("Pay MX$100 · Get MX$110");
    expect(renderToStaticMarkup(<PlaceProfileI18nProvider locale="es-MX"><Label /></PlaceProfileI18nProvider>)).toBe("Pay MX$100 · Recibe MX$110");
  });

  // MONEY (MESITA-5886): the button's two amounts are the catalog line's,
  // never English words with the verb cut off, so a Spanish guest's button
  // charges exactly what the picked row says.
  it("a picked row under es-MX: the pay button shows the row's two amounts, no English verb inside", () => {
    const live = { ...OFFER, test_mode: false };
    const html = renderToStaticMarkup(
      <PlaceProfileI18nProvider locale="es-MX">
        <VouchersPane place={{ money: live, name: "Probe", photos: [] } as unknown as PlaceDetail} actions={{ onBuyVoucher: () => {} }} pick="voucher_200" />
      </PlaceProfileI18nProvider>,
    );
    expect(row(html, "voucher_200")).toContain("data-picked");
    const deal = row(html, "voucher_200").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(deal).toContain("MX$200");
    expect(deal).toContain("MX$20 ");
    const at = html.indexOf('data-offer-pay="');
    expect(at).toBeGreaterThan(-1);
    const button = html.slice(html.indexOf(">", at) + 1, html.indexOf("</button>", at));
    expect(button).toBe("Pay MX$200");
    expect(payGetAmounts({ price_cents: 100000, bonus_cents: 15000 }, "mxn")).toEqual({ pay: "MX$1,000", get: "MX$1,150" });
    expect(payGetAmounts({ price_cents: 10000, bonus_cents: 0 }, "mxn")).toEqual({ pay: "MX$100", get: "MX$100" });
  });

  // LEGAL (Genesis B6, MESITA-5655): the no-refund statement and the invoice
  // line are the stored wording, in the guest's language; an answer without
  // them (an older cached read) still prints the defaults.
  it("prints the stored no-refund and invoice lines in the guest's language, the defaults without them", () => {
    const copy = {
      no_refund: { en: "All sales are final.", es: "Todas las ventas son finales." },
      invoice: { en: "Invoices come from the place.", es: "La factura la da el lugar." },
    };
    const money = placeMoneyFrom({ ...OFFER, checkout_copy: copy })!;
    const pane = <VouchersPane place={{ money, name: "Probe", photos: [] } as unknown as PlaceDetail} />;
    const en = renderToStaticMarkup(pane);
    expect(en).toContain("All sales are final.");
    expect(en).toContain("Invoices come from the place.");
    const es = renderToStaticMarkup(<PlaceProfileI18nProvider locale="es-MX">{pane}</PlaceProfileI18nProvider>);
    expect(es).toContain("Todas las ventas son finales.");
    expect(es).toContain("La factura la da el lugar.");
    expect(es).not.toContain("All sales are final.");
    // Who owes the credit: the place by name, never Mesita (MESITA-7246).
    expect(en).toContain("Probe sells these credits and must honor them.");
    expect(es).toContain("Probe vende estos créditos y debe respetarlos. Mesita no los vende ni los debe.");
    const old = render(placeMoneyFrom(OFFER));
    expect(old).toContain("Credits are not refundable.");
    expect(old).toContain("Need an invoice? Ask the restaurant directly.");
  });

  it("shows no test notice on the Offers page, test mode or not (MESITA-3454, Pato's call for now)", () => {
    expect(render(OFFER)).not.toContain(TEST_BAND_TEXT);
    expect(render({ ...OFFER, test_mode: false })).not.toContain(TEST_BAND_TEXT);
  });

  // THE TWO, ALWAYS (MESITA-5439, reverses MESITA-4603's hiding; Welcome
  // gone, MESITA-6212; Medium gone, MESITA-6667): Small and Big are on every
  // page; what the guest can't buy is locked.
  it("shows the two always, locking what the server doesn't sell; Buy only on `sell`; never Medium", () => {
    const html = render({ ...OFFER, test_mode: false, sell: ["voucher_200"], unavailable: { voucher_5000: "not_yet" } }, () => {});
    expect(row(html, "voucher_200")).not.toContain("data-voucher-locked");
    expect(row(html, "voucher_5000")).toContain("data-voucher-locked");
    // Medium never shows, even when an old server still sells it (MESITA-6667).
    const medium = { price_cents: 100000, bonus_cents: 20000, credit_cents: 120000, available_after_sec: 10800 };
    const stale = render({ ...OFFER, test_mode: false, sell: ["voucher_200", "voucher_1000", "voucher_5000"], catalog: { ...OFFER.catalog, voucher_1000: medium } }, () => {});
    expect(stale).not.toContain('data-voucher="voucher_1000"');
    expect(html).not.toContain('data-voucher="voucher_1000"');
    // Welcome never shows, even when the server still sells it (MESITA-6212).
    expect(html).not.toContain('data-voucher="voucher_welcome"');
    const sold = render({ ...OFFER, test_mode: false, sell: ["voucher_welcome", "voucher_200"], catalog: { ...OFFER.catalog, voucher_welcome: OFFER.catalog.voucher_200! } }, () => {});
    expect(sold).not.toContain('data-voucher="voucher_welcome"');
    // An older read: switches on, no `sell`: the two still show, all locked.
    const older = render({ ...placeMoneyFrom({ charges_enabled: true, vouchers: { voucher_200: true } })!, test_mode: false }, () => {});
    for (const k of ["voucher_200", "voucher_5000"]) expect(row(older, k)).toContain("data-voucher-locked");
    // A paused sale reads Paused.
    const paused = render({ ...OFFER, sell: ["voucher_5000"], unavailable: { ...OFFER.unavailable, voucher_200: "paused" } }, () => {});
    expect(row(paused, "voucher_200")).toContain("Paused for now");
  });

  // ONE LABEL PER GREY VOUCHER (Pato, Genesis B2 point 5, MESITA-5719): the
  // owner's switch reads "Not available", never a place's "Not at this place
  // yet"; Sold out keeps its word; no grey row is mute.
  it("a voucher switched off reads Not available; Mesita's override greys both the same way", () => {
    const all = ["voucher_200", "voucher_5000"];
    const label = (h: string, k: string) => row(h, k).replace(/<[^>]+>/g, " ");
    const oneOff = render({ ...OFFER, test_mode: false, sell: ["voucher_200"], unavailable: { voucher_5000: "off" } }, () => {});
    expect(row(oneOff, "voucher_5000")).toContain("data-voucher-locked");
    expect(label(oneOff, "voucher_5000")).toContain("Not available");
    expect(row(oneOff, "voucher_200")).not.toContain("data-voucher-locked");
    // admin_vouchers_off: the server marks every voucher "off" and Prepay off.
    const override = render({ ...OFFER, test_mode: false, sell: [], vouchers_on_sale: false, vouchers_paused: "off", unavailable: { voucher_200: "off", voucher_5000: "off" } }, () => {});
    for (const k of all) expect(label(override, k)).toContain("Not available");
    // Sold out keeps its own word.
    const mixed = render({ ...OFFER, test_mode: false, sell: ["voucher_200", "voucher_5000"], unavailable: {}, stock: { voucher_5000: { state: "sold_out", max_qty: 0 } } }, () => {});
    expect(label(mixed, "voucher_5000")).toContain("Sold out");
    // No grey row without a label, whatever the reason.
    for (const html of [oneOff, override, mixed, render({ ...OFFER, test_mode: false }, () => {})]) {
      for (const k of all) {
        const r = row(html, k);
        if (r.includes("data-voucher-locked")) expect(/data-voucher-why[^>]*>[^<]+</.test(r)).toBe(true);
      }
    }
  });

  it("the green mark is the server's; an older read without it keeps the old rule (MESITA-3408)", () => {
    expect(placeMoneyFrom({ charges_enabled: true, mesita_pay: false })?.mesita_pay).toBe(false);
    expect(placeMoneyFrom({ charges_enabled: false, mesita_pay: true })?.mesita_pay).toBe(true);
    expect(placeMoneyFrom({ charges_enabled: true })?.mesita_pay).toBe(true);
    expect(placeMoneyFrom({ charges_enabled: false })?.mesita_pay).toBe(false);
  });

  it("formats cents and never adds", () => {
    expect(pesos(22000, "mxn")).toBe("MX$220");
    expect(pesos(120000, "mxn")).toBe("MX$1,200");
    expect(pesos(1050, "mxn")).toBe("MX$10.50");
    // The H1 card (MESITA-6429): the price, what lands now, the bonus and
    // when it lands.
    const big = row(render(OFFER), "voucher_5000").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(big).toContain("Pay MX$2,000 Get MX$2,000 right now Get MX$400 in 3 hours");
    expect(row(render(OFFER), "voucher_5000")).toContain("+20%");
    expect(row(render(OFFER), "voucher_200").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")).toContain("Pay MX$200");
  });

  it("no amount on the page reads without its currency (MESITA-5559)", () => {
    const text = render(OFFER).replace(/<[^>]+>/g, " ");
    expect(text).toMatch(/MX\$\d/);
    // A "$" with a digit after it always follows MX or US.
    expect(text.match(/(?<!MX|US)\$\d[\d,.]*/g) ?? []).toEqual([]);
    expect(text).not.toMatch(/\d(?:\.\d\d)?MX\b/);
  });

  it("the pending time is the server's; a bad one is no time (MESITA-4224)", () => {
    const at = "2026-11-17T18:40:00.000Z";
    expect(placeMoneyFrom({ balance: { pending_cents: 100, next_ready_at: at } })?.balance?.next_ready_at).toBe(at);
    expect(placeMoneyFrom({ balance: { pending_cents: 100, next_ready_at: "soon" } })?.balance?.next_ready_at).toBeNull();
    expect(readyClock("nope")).toBe("");
  });
});

/** One row's markup, by its voucher key. */
function row(html: string, key: string): string {
  const start = html.indexOf(`data-voucher="${key}"`);
  expect(start).toBeGreaterThan(-1);
  const end = html.indexOf("</li>", start);
  return html.slice(start, end);
}

describe("placeMoneyFrom", () => {
  it("reads the offer, the catalog and the balance; a bad line is dropped", () => {
    const m = placeMoneyFrom({
      charges_enabled: true,
      test_mode: true,
      currency: "mxn",
      vouchers: { voucher_200: true, voucher_5000: true },
      sell: ["voucher_200", "bogus"],
      unavailable: { voucher_5000: "needs_instagram" },
      catalog: {
        voucher_200: { price_cents: 20000, bonus_cents: 2000, credit_cents: 22000, available_after_sec: 3600 },
        voucher_5000: { price_cents: "100" },
      },
      balance: { available_cents: 22000, pending_cents: 0, held_cents: 0, spendable_cents: 22000 },
    });
    expect(m?.sell).toEqual(["voucher_200"]);
    expect(m?.unavailable).toEqual({ voucher_5000: "needs_instagram" });
    expect(m?.catalog.voucher_200?.credit_cents).toBe(22000);
    expect(m?.catalog.voucher_5000).toBeUndefined();
    expect(m?.balance?.available_cents).toBe(22000);
    expect(m?.test_mode).toBe(true);
    expect(m?.vouchers.voucher_1000).toBe(false);
  });

  it("reads an older EF's money as nothing for sale", () => {
    const m = placeMoneyFrom({ charges_enabled: true, vouchers: { voucher_200: true } });
    expect(m?.sell).toEqual([]);
    expect(m?.balance).toBeNull();
    expect(m?.test_mode).toBe(false);
    expect(placeMoneyFrom(null)).toBeUndefined();
  });

  // MESITA-5583 (Genesis B4): the place's credit, in money.
  it("reads the place's credit available and limit; null stays null, an older read has none", () => {
    expect(placeMoneyFrom({ place_credit: { available_cents: 400000, limit_cents: 600000 } })?.place_credit).toEqual({ available_cents: 400000, limit_cents: 600000 });
    expect(placeMoneyFrom({ place_credit: null })?.place_credit).toBeNull();
    expect("place_credit" in placeMoneyFrom({ charges_enabled: true })!).toBe(false);
    // A bad number is no answer, never a wrong one; available never reads above the limit.
    expect("place_credit" in placeMoneyFrom({ place_credit: { available_cents: "4", limit_cents: 600000 } })!).toBe(false);
    expect("place_credit" in placeMoneyFrom({ place_credit: { available_cents: -1, limit_cents: 600000 } })!).toBe(false);
    expect(placeMoneyFrom({ place_credit: { available_cents: 700000, limit_cents: 600000 } })?.place_credit).toEqual({ available_cents: 600000, limit_cents: 600000 });
  });

  it("reads no 'few': an older answer's few is plenty, with its max_qty", () => {
    const m = placeMoneyFrom({ stock: { voucher_200: { state: "few", max_qty: 2 }, voucher_1000: { state: "sold_out", max_qty: 0 }, voucher_5000: { state: "plenty", max_qty: 1 } } });
    expect(m?.stock).toEqual({ voucher_200: { state: "plenty", max_qty: 2 }, voucher_1000: { state: "sold_out", max_qty: 0 }, voucher_5000: { state: "plenty", max_qty: 1 } });
  });
});
