// CREDITS, EXPLAINED ONCE (MESITA-5302). Pato, 2026-11-30: "super important
// to clarify that … credits is only for visits inside the restaurant …
// cannot be used in external delivery apps like uber eats or doordash or
// rappi … only for in-person visits". One source for every place that
// explains credits: the Offers page's How it works, the Loyalty Card's How it
// works, and Settings › FAQs, on the web and (copied by `deno task
// sync-shared`) on the phone. Pure words: its one import is the catalog.
//
// Every line is a rule the code enforces today (docs/vouchers/catalog-and-prices.md): the bonus
// lands 3 hours after the purchase; credits pay a bill at their own place,
// never the tip; they never expire; Send Gift makes a one-time link; a
// refunded purchase takes back its credits and bonus.

import { placeProfileLocaleOf, placeProfileWord, type PlaceProfileCatalogKey } from "../i18n/catalog";

/** THE WORDS IN TWO LANGUAGES (MESITA-5923): every sentence below lives in
 *  the place screen's catalog (i18n/catalog.ts), read by locale ("es",
 *  "es-MX" Spanish; any other English). The
 *  constants are the English, for a caller with no locale yet (the phone
 *  until MESITA-5833). */
export type CreditsHelp = {
  /** The in-person rule, said first and on its own (Pato: "super
   *  important"). Only through the Mesita app (MESITA-5359). */
  inPerson: { title: string; text: string };
  /** The one line under the Offers list. */
  footer: string;
  /** How credits work, in order: the Loyalty Card's How it works, and the
   *  closing rules of the Offers page's. */
  rules: readonly { title: string; text: string }[];
  /** Settings › FAQs: short answers, plain words. */
  faqs: readonly { q: string; a: string }[];
};

const RULES: readonly [PlaceProfileCatalogKey, PlaceProfileCatalogKey][] = [
  ["ruleBuyTitle", "ruleBuyText"],
  ["ruleBonusTitle", "ruleBonusText"],
  ["ruleTableTitle", "ruleTableText"],
  ["ruleExpireTitle", "ruleExpireText"],
  ["ruleGiftTitle", "ruleGiftText"],
];

const FAQS: readonly [PlaceProfileCatalogKey, PlaceProfileCatalogKey | null][] = [
  ["faqWhatQ", "faqWhatA"],
  ["faqOwedQ", "faqOwedA"],
  // "No." and the in-person rule.
  ["faqDeliveryQ", null],
  ["faqNoAppQ", "faqNoAppA"],
  ["faqBonusQ", "faqBonusA"],
  ["faqExpireQ", "faqExpireA"],
  ["faqTipQ", "faqTipA"],
  ["faqHowQ", "faqHowA"],
  ["faqGiftQ", "faqGiftA"],
  ["faqRefundQ", "faqRefundA"],
  ["faqVerifiedQ", "faqVerifiedA"],
  ["faqAddQ", "faqAddA"],
];

/** Every credits explanation in the guest's language. */
export function creditsHelp(locale: string | null | undefined): CreditsHelp {
  const w = (k: PlaceProfileCatalogKey) => placeProfileWord(locale, k);
  const inPerson = { title: w("inPersonTitle"), text: w("inPersonText") };
  return {
    inPerson,
    footer: w("creditsFooter"),
    rules: RULES.map(([title, text]) => ({ title: w(title), text: w(text) })),
    faqs: FAQS.map(([q, a]) => ({ q: w(q), a: a ? w(a) : `${w("answerNo")} ${inPerson.text}` })),
  };
}

/** WHO SELLS AND OWES THE CREDIT (Pato, 2026-12-17, MESITA-7246): the place,
 *  by name, never Mesita. Printed wherever a guest is about to pay for credit;
 *  a place with no name yet reads "The restaurant". */
export function creditsOwedBy(locale: string | null | undefined, place: string | null | undefined): string {
  const name = place?.trim() || (placeProfileLocaleOf(locale) === "es-MX" ? "El restaurante" : "The restaurant");
  return placeProfileWord(locale, "creditsOwedBy", { place: name });
}

const ENGLISH = creditsHelp("en");

/** The in-person rule in English. */
export const IN_PERSON: { readonly title: string; readonly text: string } = ENGLISH.inPerson;

/** The one line under the Offers list, in English. */
export const CREDITS_FOOTER: string = ENGLISH.footer;

/** THE TWO LEGAL LINES (MESITA-5655, Genesis B6): the no-refund statement and
 *  the invoice line, in English and Spanish. The server sends them from
 *  money_config.checkout_copy (Admin › Offers edits them, MESITA-5600) on the
 *  offer (consumer-vouchers-list, consumer-place-get) and on the wallet read
 *  (consumer-wallet-get); Buy Credits and the voucher ticket print them. */
export type CheckoutCopyLine = { en: string; es: string };
export type CheckoutCopy = { no_refund: CheckoutCopyLine; invoice: CheckoutCopyLine };

/** Only for an answer that lacks a line (an older cached read): the server's
 *  defaults (_shared/wallet/checkout-copy.ts), never the live wording. */
export const CHECKOUT_COPY_FALLBACK: { [K in keyof CheckoutCopy]: CheckoutCopyLine } = {
  no_refund: {
    en: "Credits are not refundable.",
    es: "Los créditos no son reembolsables.",
  },
  invoice: {
    en: "Need an invoice? Ask the restaurant directly.",
    es: "¿Necesitas factura? Pídela directamente al restaurante.",
  },
};

/** The answer's `checkout_copy`, each line and language a non-empty string or
 *  absent; nothing usable reads undefined. */
export function checkoutCopyFrom(raw: unknown): Partial<Record<keyof CheckoutCopy, Partial<CheckoutCopyLine>>> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Partial<Record<keyof CheckoutCopy, Partial<CheckoutCopyLine>>> = {};
  for (const line of ["no_refund", "invoice"] as const) {
    const l = (raw as Record<string, unknown>)[line];
    if (!l || typeof l !== "object") continue;
    const words: Partial<CheckoutCopyLine> = {};
    for (const lang of ["en", "es"] as const) {
      const w = (l as Record<string, unknown>)[lang];
      if (typeof w === "string" && w.trim() !== "") words[lang] = w.trim();
    }
    if (words.en || words.es) out[line] = words;
  }
  return out.no_refund || out.invoice ? out : undefined;
}

/** The two lines in the guest's language ("es", "es-MX" read Spanish; any
 *  other English), each from the answer, else its fallback. */
export function checkoutLines(
  copy: Partial<Record<keyof CheckoutCopy, Partial<CheckoutCopyLine>>> | null | undefined,
  locale: string | null | undefined,
): { noRefund: string; invoice: string } {
  const base = (locale ?? "").trim().toLowerCase().split(/[-_]/)[0];
  const lang: keyof CheckoutCopyLine = base === "es" ? "es" : "en";
  return {
    noRefund: copy?.no_refund?.[lang] ?? CHECKOUT_COPY_FALLBACK.no_refund[lang],
    invoice: copy?.invoice?.[lang] ?? CHECKOUT_COPY_FALLBACK.invoice[lang],
  };
}

/** How credits work, in English. */
export const CREDIT_RULES: readonly { title: string; text: string }[] = ENGLISH.rules;

/** Settings › FAQs, in English. */
export const CREDITS_FAQS: readonly { q: string; a: string }[] = ENGLISH.faqs;
