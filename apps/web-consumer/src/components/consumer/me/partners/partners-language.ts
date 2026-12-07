// Dates on Me › Partners, in the reader's language (moved from the old
// partners.mesita.ai console, MESITA-6280).

/** A list row's date: "Dec 5, 2026", "5 dic 2026". */
export function shortDate(language: string, iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return new Intl.DateTimeFormat(language, { dateStyle: "medium" }).format(at);
}

/** A date as the reader writes it: "December 5, 2027", "5 de diciembre de 2027". */
export function longDate(language: string, iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return new Intl.DateTimeFormat(language, { dateStyle: "long" }).format(at);
}
