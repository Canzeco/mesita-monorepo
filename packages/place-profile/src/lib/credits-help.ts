// CREDITS, EXPLAINED ONCE (MESITA-5302). Pato, 2026-11-30: "super important
// to clarify that … credits is only for visits inside the restaurant …
// cannot be used in external delivery apps like uber eats or doordash or
// rappi … only for in-person visits". One source for every place that
// explains credits: the Offers page's How it works, the Loyalty Card's How it
// works, and Settings › FAQs, on the web and (copied by `deno task
// sync-shared`) on the phone. Pure words, no imports.
//
// Every line is a rule the code enforces today (Docs › Credits): the bonus
// lands 3 hours after the purchase; credits pay a bill at their own place,
// never the tip; they never expire; Send Gift makes a one-time link; a
// refunded purchase takes back its credits and bonus.

/** The in-person rule, said first and on its own (Pato: "super important").
 *  Only through the Mesita app (MESITA-5359). */
export const IN_PERSON = {
  title: "In person, with the Mesita app",
  text: "Credits are for visits inside the restaurant, and you pay with them only in the Mesita app: open Pay Bill and show your QR to your waiter. They don't work in Uber Eats, DoorDash, Rappi or any other delivery app.",
} as const;

/** The one line under the Offers list. */
export const CREDITS_FOOTER = "Credits work only here, in person, with the Mesita app, and never expire.";

/** THE TWO LEGAL LINES (MESITA-5655, Genesis B6): the no-refund statement and
 *  the invoice line, in English and Spanish. The server sends them from
 *  money_config.checkout_copy (Admin › Offers edits them, MESITA-5600) on the
 *  offer (consumer-vouchers-list, consumer-place-get) and on the wallet read
 *  (consumer-wallet-get); Buy Credits and the voucher ticket print them.
 *  Brazilian Portuguese (MESITA-5899): the answer's `pt` when it carries one,
 *  else the built-in default below, never English. */
export type CheckoutCopyLine = { en: string; es: string; pt?: string };
export type CheckoutCopy = { no_refund: CheckoutCopyLine; invoice: CheckoutCopyLine };

/** Only for an answer that lacks a line (an older cached read): the server's
 *  defaults (_shared/wallet/checkout-copy.ts), never the live wording. */
export const CHECKOUT_COPY_FALLBACK: { [K in keyof CheckoutCopy]: Required<CheckoutCopyLine> } = {
  no_refund: {
    en: "Credits are not refundable.",
    es: "Los créditos no son reembolsables.",
    pt: "Os créditos não são reembolsáveis.",
  },
  invoice: {
    en: "Need an invoice? Ask the restaurant directly.",
    es: "¿Necesitas factura? Pídela directamente al restaurante.",
    pt: "Precisa de nota fiscal? Peça diretamente ao restaurante.",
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
    for (const lang of ["en", "es", "pt"] as const) {
      const w = (l as Record<string, unknown>)[lang];
      if (typeof w === "string" && w.trim() !== "") words[lang] = w.trim();
    }
    if (words.en || words.es || words.pt) out[line] = words;
  }
  return out.no_refund || out.invoice ? out : undefined;
}

/** The two lines in the guest's language ("es", "es-MX" read Spanish; "pt",
 *  "pt-BR" Portuguese; any other English), each from the answer, else its
 *  fallback. */
export function checkoutLines(
  copy: Partial<Record<keyof CheckoutCopy, Partial<CheckoutCopyLine>>> | null | undefined,
  locale: string | null | undefined,
): { noRefund: string; invoice: string } {
  const base = (locale ?? "").trim().toLowerCase().split(/[-_]/)[0];
  const lang: keyof CheckoutCopyLine = base === "es" ? "es" : base === "pt" ? "pt" : "en";
  return {
    noRefund: copy?.no_refund?.[lang] ?? CHECKOUT_COPY_FALLBACK.no_refund[lang],
    invoice: copy?.invoice?.[lang] ?? CHECKOUT_COPY_FALLBACK.invoice[lang],
  };
}

/** How credits work, in order: the Loyalty Card's How it works, and the
 *  closing rules of the Offers page's. */
export const CREDIT_RULES: readonly { title: string; text: string }[] = [
  { title: "Buy credits", text: "Pick an offer and pay with your card. What you pay is yours to use right away." },
  { title: "Get your bonus", text: "Your bonus lands 3 hours later, by itself." },
  { title: "Pay at the table", text: "Open Pay Bill and show your QR to your waiter. Credits pay any bill at this place, never the tip." },
  { title: "Never expire", text: "Credits stay on your card until you use them." },
  { title: "Send a gift", text: "Tap Send Gift to share a link. The first friend who accepts it gets the credit." },
];

/** Settings › FAQs: short answers, plain words. */
export const CREDITS_FAQS: readonly { q: string; a: string }[] = [
  { q: "What are credits?", a: "Money you prepay at one place, plus a bonus. You spend them on your bills at that place only." },
  { q: "Can I use credits for delivery?", a: `No. ${IN_PERSON.text}` },
  { q: "Can I pay with credits without the app?", a: "No. Credits work only in the Mesita app. Open Pay Bill and show your QR to your waiter." },
  { q: "When does my bonus arrive?", a: "3 hours after you buy. What you paid is ready right away." },
  { q: "Do credits expire?", a: "No, never." },
  { q: "Can credits pay the tip?", a: "No. Credits pay the bill only. Pay the tip by card or cash." },
  { q: "How do I pay with credits?", a: "At the place, open Pay Bill and show your QR to your waiter." },
  {
    q: "Can I send credits to a friend?",
    a: "Yes. On the place's card, tap Send Gift and share the link. The first person who accepts it gets the credit. Until then, you can take it back.",
  },
  {
    q: "Can I get a refund?",
    a: "Ask the place, or write to us from Contact. A refunded purchase takes back its credits and bonus. Refunds show in Settings › Refunds.",
  },
  {
    q: "What does Verified mean on Instagram?",
    a: "Verified means you proved the handle is yours by sending us a one-time code from that account. Not verified means it's saved but not checked.",
  },
  { q: "How do I add a place?", a: "Tap Add a place on Home or Search and find it. An AI builds its profile from the web. If adding costs something, you see the price before you pay." },
];
