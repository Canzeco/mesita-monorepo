import i18n from "./config";

/** The tag a date or number is written in: `lng` when the runtime accepts it,
 *  else "en-US", so a tag that is not BCP-47 reads English instead of throwing
 *  a RangeError (MESITA-5953). "en" is "en-US". */
export function dateTag(lng: string | null | undefined): string {
  if (!lng || lng === "en") return "en-US";
  try {
    new Intl.DateTimeFormat(lng);
    return lng;
  } catch {
    return "en-US";
  }
}

/** The guest's tag right now: the phone's language (MESITA-5954). */
export function guestTag(): string {
  return dateTag(i18n.language);
}
