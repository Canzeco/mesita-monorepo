// The words of every push, in the guest's language (MESITA-5826; Pato,
// 2026-12-04, Genesis L2 point 19 and L6).
//
// THE LANGUAGES are the message catalogs' codes, the same two as
// consumers.locale (MESITA-5707) and consumer_push_tokens.locale: en and
// es-MX (Portuguese left in MESITA-7237). The sender (./push.ts) picks one per
// device: the guest's saved choice, else the language the device registered
// with, else English.
//
// THE SENTENCES. One flat catalog per language, one key per sentence. A push
// about a place carries the place's name as its title, never translated; the
// body is the sentence. A key ending in `.unnamed` is the body when the name
// is missing and the title is "Mesita". Status words and product names stay
// in English, by assets/i18n/glossary.json: scripts/check-glossary.ts reads
// these catalogs beside the apps' own, so a translation that drops a term
// fails CI.
//
// AMOUNTS are never formatted here. A sentence with money names a slot,
// `{amount}`, `{bonus}` or `{credit}`, and the caller passes the text moneyLabel
// (_shared/core/money-label.ts) built: "MX$1,150", "US$29". The currency
// stays in front in every language (Genesis Rule 4).
//
// The Me › Notifications rows are not built here: each app builds them from
// the row's payload, in its own catalog.
//
// Plain data and pure functions with no import, so the root's Deno
// (scripts/check-glossary.ts) reads this file as it is.

export const PUSH_LOCALES = ["en", "es-MX"] as const;
export type PushLocale = typeof PUSH_LOCALES[number];

/** One of the two codes, exactly as written. */
function isPushLocale(value: unknown): value is PushLocale {
  return typeof value === "string" && (PUSH_LOCALES as readonly string[]).includes(value);
}

/** A phone's language tag ("es-AR", "pt_PT", "en") as a catalog's code, by
 *  its base language: es-* is es-MX, en-* is en. pt-* is en too: a
 *  phone in Portuguese, or an older build that still has it, reads English
 *  (MESITA-7237). The app's twin is apps/mobile/shared/src/lib/i18n/language.ts deviceLanguage.
 *  Null for any other language, and for anything that is not a short tag. */
export function pushLocaleOf(tag: unknown): PushLocale | null {
  if (typeof tag !== "string" || tag.length > 35) return null;
  if (isPushLocale(tag)) return tag;
  const base = tag.trim().toLowerCase().split(/[-_]/)[0];
  if (base === "en" || base === "pt") return "en";
  if (base === "es") return "es-MX";
  return null;
}

/** The language of one device's push: the guest's saved choice, else the
 *  device's own, else English. */
export function pickPushLocale(saved: unknown, device: unknown): PushLocale {
  if (isPushLocale(saved)) return saved;
  if (isPushLocale(device)) return device;
  return "en";
}

/** English: the base. Every other catalog has exactly these keys. */
const EN = {
  // Reservations (_shared/reservations/push.ts): the place's name is the
  // title, the sentence says what it did.
  "reservation.made": "Is being asked for your table.",
  "reservation.made.unnamed": "The place is being asked for your table.",
  "reservation.confirmed": "Confirmed your table.",
  "reservation.confirmed.unnamed": "The place confirmed your table.",
  "reservation.declined": "Couldn't take your table.",
  "reservation.declined.unnamed": "The place couldn't take your table.",
  "reservation.counter_offer": "Offered another time.",
  "reservation.counter_offer.unnamed": "The place offered another time.",
  "reservation.change_proposed": "Asked to change your table.",
  "reservation.change_proposed.unnamed": "The place asked to change your table.",
  "reservation.unreachable": "Didn't answer when Mesita called.",
  "reservation.unreachable.unnamed": "The place didn't answer when Mesita called.",
  "reservation.unresolved": "No table was booked. Open it to see why.",
  "reservation.unresolved.unnamed": "No table was booked. Open it to see why.",
  "reservation.place_cancelled": "Cancelled your table.",
  "reservation.place_cancelled.unnamed": "The place cancelled your table.",
  "reservation.other": "Updated your reservation.",
  "reservation.other.unnamed": "The place updated your reservation.",
  // Money (MESITA-5757, MESITA-5809): the place's name is the title.
  "credit.paid": "{amount} in credits arrived.",
  // {wait} is waitText's, read from the row's bonus_wait_minutes (MESITA-6767),
  // so the sentence never disagrees with when the bonus lands.
  "credit.paid_with_bonus": "{amount} in credits arrived. Bonus of {bonus} in {wait}.",
  "credit.bonus": "Your bonus of {amount} in credits arrived.",
  "bill.paid": "{amount} paid.",
  // Premier billing (MESITA-6472): the place's name is the title.
  "premier.renewal_failed": "Your Premier renewal payment didn't go through. Stripe will try again; the place keeps Premier meanwhile.",
  "premier.ended": "Premier ended: the renewal payment didn't go through. The place is Standard now.",
  // MESITA-6479, to the owner: a guest's Premier ended with no take-over.
  "premier.take_over": "The Premier a guest paid for here ended; the place is Standard now. Subscribe to keep it Premier.",
  // Premier (MESITA-6471): the place's name is the title; {tier} is the
  // plan's name, Premier (or Max for a year of the retired Max), {date} the
  // renewal day as the sender writes it in this language.
  "premier.renews": "Your {tier} renews on {date} for {amount}.",
  // Bids (MESITA-6545), to a place's team: the place's name is the title.
  // {amount} the bid, {percent} its bonus now, {minutes} the minutes it has
  // left, {credit} what the guest would get (amount + bonus).
  "bid.team_new": "New bid · {amount} at {percent} · {minutes} minutes",
  "bid.team_sixty": "Bid now at {percent} · {credit} credit",
  "bid.team_last": "Last 5 minutes: {amount} at {percent}",
  // Bids (MESITA-6767), to the guest who bid: the place's name is the title
  // where there is one. accepted is the won bid's credit_arrived push.
  "bid.accepted": "Accepted your bid. {amount} in credits now, {bonus} bonus in {wait}.",
  "bid.accepted.unnamed": "A place accepted your bid. {amount} in credits now, {bonus} bonus in {wait}.",
  "bid.failed": "Your card was declined, so your bid is closed. Nothing was charged.",
  "bid.expired": "No place accepted your bid. Nothing was charged.",
  // A Commerce account ended (MESITA-7124): its guests, its team, its guarantor.
  "commerce.credit_locked": "Your credit is locked. Mesita pays you when the restaurant pays Mesita.",
  "commerce.ended": "Your Commerce account ended. Nothing sells on it anymore.",
  "commerce.guarantor_debt": "Its Commerce account ended and it owes Mesita. You signed as its guarantor.",
  // A guest's Refund and bank account (MESITA-7131): the place's name is the
  // title of the first three, Mesita of the last.
  "refund.funded": "The restaurant paid. Open your Refund to see what's next.",
  "refund.not_recovered": "We couldn't recover your money from the restaurant, so we can't pay this Refund. We're sorry.",
  "refund.paid": "Your Refund was paid to your bank.",
  "refund.returned": "Your Refund didn't reach your bank. Open it to see what's next.",
  "payee.bank_changed": "Your bank account for payments from Mesita changed. If this wasn't you, write to us.",
  // {count} minutes or hours: waitText.
  "wait.minute": "{count} minute",
  "wait.minutes": "{count} minutes",
  "wait.hour": "{count} hour",
  "wait.hours": "{count} hours",
} as const;

export type PushTextKey = keyof typeof EN;

export const PUSH_TEXT: Readonly<Record<PushLocale, Readonly<Record<PushTextKey, string>>>> = {
  en: EN,
  "es-MX": {
    "reservation.made": "Está recibiendo tu solicitud de mesa.",
    "reservation.made.unnamed": "El lugar está recibiendo tu solicitud de mesa.",
    "reservation.confirmed": "Confirmó tu mesa.",
    "reservation.confirmed.unnamed": "El lugar confirmó tu mesa.",
    "reservation.declined": "No pudo darte la mesa.",
    "reservation.declined.unnamed": "El lugar no pudo darte la mesa.",
    "reservation.counter_offer": "Te ofreció otro horario.",
    "reservation.counter_offer.unnamed": "El lugar te ofreció otro horario.",
    "reservation.change_proposed": "Pidió cambiar tu mesa.",
    "reservation.change_proposed.unnamed": "El lugar pidió cambiar tu mesa.",
    "reservation.unreachable": "No contestó cuando Mesita llamó.",
    "reservation.unreachable.unnamed": "El lugar no contestó cuando Mesita llamó.",
    "reservation.unresolved": "No se reservó mesa. Ábrela para ver por qué.",
    "reservation.unresolved.unnamed": "No se reservó mesa. Ábrela para ver por qué.",
    "reservation.place_cancelled": "Canceló tu mesa.",
    "reservation.place_cancelled.unnamed": "El lugar canceló tu mesa.",
    "reservation.other": "Actualizó tu reservación.",
    "reservation.other.unnamed": "El lugar actualizó tu reservación.",
    "credit.paid": "Llegaron {amount} en créditos.",
    "credit.paid_with_bonus": "Llegaron {amount} en créditos. Bono de {bonus} en {wait}.",
    "credit.bonus": "Llegó tu bono de {amount} en créditos.",
    "bill.paid": "{amount} pagados.",
    "premier.renewal_failed": "No se pudo cobrar la renovación de Premier. Stripe lo intentará de nuevo; el lugar conserva Premier mientras tanto.",
    "premier.ended": "Premier terminó: no se pudo cobrar la renovación. El lugar ahora es Standard.",
    "premier.take_over": "Terminó el Premier que pagaba un cliente; el lugar ahora es Standard. Suscríbete para mantenerlo en Premier.",
    "premier.renews": "Tu {tier} se renueva el {date} por {amount}.",
    "bid.team_new": "Nueva oferta · {amount} al {percent} · {minutes} minutos",
    "bid.team_sixty": "La oferta va en {percent} · {credit} de crédito",
    "bid.team_last": "Últimos 5 minutos: {amount} al {percent}",
    "bid.accepted": "Aceptó tu oferta. {amount} en créditos ahora, bono de {bonus} en {wait}.",
    "bid.accepted.unnamed": "Un lugar aceptó tu oferta. {amount} en créditos ahora, bono de {bonus} en {wait}.",
    "bid.failed": "Tu tarjeta fue rechazada, así que tu oferta se cerró. No se cobró nada.",
    "bid.expired": "Ningún lugar aceptó tu oferta. No se cobró nada.",
    "commerce.credit_locked": "Tu crédito está bloqueado. Mesita te paga cuando el restaurante le pague a Mesita.",
    "commerce.ended": "Tu cuenta de Commerce terminó. Ya no vende nada.",
    "commerce.guarantor_debt": "Su cuenta de Commerce terminó y le debe a Mesita. Firmaste como su obligado solidario.",
    "refund.funded": "El restaurante pagó. Abre tu Refund para ver qué sigue.",
    "refund.not_recovered": "No pudimos recuperar tu dinero del restaurante, así que no podemos pagar este Refund. Lo sentimos.",
    "refund.paid": "Tu Refund se pagó a tu banco.",
    "refund.returned": "Tu Refund no llegó a tu banco. Ábrelo para ver qué sigue.",
    "payee.bank_changed": "Cambió la cuenta bancaria donde Mesita te paga. Si no fuiste tú, escríbenos.",
    "wait.minute": "{count} minuto",
    "wait.minutes": "{count} minutos",
    "wait.hour": "{count} hora",
    "wait.hours": "{count} horas",
  },
};

/** The values a sentence's slots take: amounts as moneyLabel wrote them, a
 *  day as the sender wrote it, a tier's English name. */
type PushTextSlot = "amount" | "bonus" | "date" | "tier" | "percent" | "minutes" | "credit" | "wait" | "count";
type PushTextValues = Partial<Record<PushTextSlot, string>>;

/** One sentence in one language, its slots filled. A slot with no value is
 *  left as it is written, so a missing amount is visible in a test, never a
 *  guessed number. English is the fallback for a key a catalog lacks. */
export function pushText(locale: PushLocale, key: PushTextKey, values: PushTextValues = {}): string {
  const sentence = PUSH_TEXT[locale]?.[key] ?? EN[key];
  return sentence.replace(/\{(amount|bonus|date|tier|percent|minutes|credit|wait|count)\}/g, (slot, name: PushTextSlot) => values[name] ?? slot);
}

/** How long until a bonus lands, in one language, from the row's
 *  bonus_wait_minutes (MESITA-6767): whole hours as hours ("1 hour",
 *  "3 hours"), anything else as minutes ("45 minutes"). Null for a wait that
 *  is not a whole number of minutes above zero: the caller then says no
 *  wait at all, never a guessed one. */
export function waitText(locale: PushLocale, minutes: unknown): string | null {
  if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes <= 0) return null;
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return pushText(locale, hours === 1 ? "wait.hour" : "wait.hours", { count: String(hours) });
  }
  return pushText(locale, minutes === 1 ? "wait.minute" : "wait.minutes", { count: String(minutes) });
}
