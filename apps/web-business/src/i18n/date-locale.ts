// THE DATE'S LOCALE (MESITA-5954): every date and number the console prints
// follows the console's language, as ViewsLog's did first. English keeps the
// form each place always had (`english`: "en-US" for "Mar 4, 2027", "en-GB"
// for "21 Nov"); a tag the runtime refuses reads English instead of throwing.

export function dateLocale(language: string | null | undefined, english = "en-US"): string {
  if (!language || language === "en") return english;
  try {
    new Intl.DateTimeFormat(language);
    return language;
  } catch {
    return english;
  }
}
