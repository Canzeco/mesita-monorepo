// MESITA-7684: the Offer's words go on a public Google profile under the
// place's name, so a title Google cuts or a voucher the place turned Off is
// a wrong promise; and `source` arrives on a public endpoint.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { GOOGLE_TITLE_MAX, OFFER_LANGS, offerText, viewSource } from "./google-offer.ts";

// Small ×1 +10%, Big ×10 +20% in each currency Mesita sells in.
const SMALL: Record<string, number> = { MXN: 200_00, USD: 10_00, CAD: 10_00 };

Deno.test("offerText: every title fits Google's limit and no voucher that is Off is named", () => {
  for (const currency of Object.keys(SMALL)) {
    const small = { price_cents: SMALL[currency], credit_cents: Math.round(SMALL[currency] * 1.1) };
    const big = { price_cents: SMALL[currency] * 10, credit_cents: SMALL[currency] * 12 };
    for (const lang of OFFER_LANGS) {
      const both = offerText({ small, big }, lang, currency);
      const onlySmall = offerText({ small, big: null }, lang, currency);
      const onlyBig = offerText({ small: null, big }, lang, currency);
      for (const t of [both, onlySmall, onlyBig]) {
        assert(t !== null);
        assert(t.title.length <= GOOGLE_TITLE_MAX, `${lang} ${currency}: ${t.title}`);
      }
      assert(both!.title.startsWith("20%"));
      assert(onlyBig!.title.startsWith("20%"));
      assert(onlySmall!.title.startsWith("10%"));
      // Big's credit (…,400 / 120) is in no text when Big is Off, and the reverse.
      const bigGets = both!.details.match(/[A-Z]{2}\$[\d,]+/g)![1];
      assert(!onlySmall!.details.includes(bigGets), `${lang} ${currency}: names Big while Off`);
      assertEquals(onlyBig!.details.match(/[A-Z]{2}\$[\d,]+/g)!.length, 2);
    }
  }
});

// MESITA-8092: Medium is a voucher a place sells, so the Offer names it when
// it is On and never when it is Off.
Deno.test("offerText: Medium On is named between Big and Small; Off it is in no text; alone it is the Offer", () => {
  const small = { price_cents: 200_00, credit_cents: 210_00 };
  const medium = { price_cents: 500_00, credit_cents: 550_00 };
  const big = { price_cents: 2_000_00, credit_cents: 2_400_00 };
  for (const lang of OFFER_LANGS) {
    const all = offerText({ small, medium, big }, lang, "MXN")!;
    assert(all.title.startsWith("20%") && all.title.length <= GOOGLE_TITLE_MAX);
    assertEquals(all.details.match(/MX\$[\d,]+/g), ["MX$2,000", "MX$2,400", "MX$500", "MX$550", "MX$200", "MX$210"]);
    const off = offerText({ small, medium: null, big }, lang, "MXN")!;
    assert(!off.details.includes("MX$550"), `${lang}: names Medium while Off`);
    assertEquals(offerText({ small, big }, lang, "MXN"), off);
    const alone = offerText({ small: null, medium, big: null }, lang, "MXN")!;
    assert(alone.title.startsWith("10%"));
    assertEquals(alone.details.match(/MX\$[\d,]+/g), ["MX$500", "MX$550"]);
  }
});

Deno.test("offerText: no voucher On is no Offer", () => {
  assertEquals(offerText({ small: null, big: null }, "en", "MXN"), null);
  assertEquals(offerText({ small: { price_cents: 0, credit_cents: 0 }, big: null }, "en", "MXN"), null);
});

Deno.test("viewSource: only the literal google is kept", () => {
  assertEquals(viewSource("google"), "google");
  for (const raw of ["Google", "google ", "facebook", "", null, undefined, 1, { a: 1 }, ["google"]]) assertEquals(viewSource(raw), null);
});
