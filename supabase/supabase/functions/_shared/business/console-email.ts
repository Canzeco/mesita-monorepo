// _shared/business/console-email.ts — what every email to a place's people
// shares (MESITA-7844): the Business console's address, which each one links
// to, and the language rule for an email that stores none.
//
// Used by the invite (invite-email.ts), the owner and team emails
// (place-emails.ts) and the balance limit decision
// (_shared/admin/credit-line-notify.ts).

export type EmailLanguage = "en" | "es-MX";

export const BUSINESS_CONSOLE_ORIGIN = "https://business.mesita.ai";

/** The language of an email with none stored: a place in pesos reads Spanish,
 *  any other English. */
export function emailLanguage(currency: string): EmailLanguage {
  return currency.toUpperCase() === "MXN" ? "es-MX" : "en";
}
