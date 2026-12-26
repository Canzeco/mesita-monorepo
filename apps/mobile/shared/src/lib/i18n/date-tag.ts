import { dateLocale } from "@/generated/shared/lib/money";

import i18n from "./config";

/** The guest's tag right now: the phone's language (MESITA-5954). A tag that
 *  is not BCP-47 reads English ("en-US") instead of throwing a RangeError
 *  (MESITA-5953); "en" is "en-US". */
export function guestTag(): string {
  return dateLocale(i18n.language);
}
