import { UUID } from "./uuid";

/** The place in its printed QR or its link, or null: another site's code, or a
 *  Mesita code that is not a place's (a guest's own card, a bill). Paper holds
 *  two addresses: https://mesita.ai/w/<place id>, printed since MESITA-8190
 *  (docs/guest-web/links.md), and https://rewards.mesita.ai/<place id> before
 *  it. The scanner reads both here and nowhere else (MESITA-8063). */
export function readPlaceCode(text: string): string | null {
  const m = /^https:\/\/(?:rewards\.mesita\.ai|(?:www\.)?mesita\.ai\/w)\/([^/?#]+)\/?(?:[?#].*)?$/i.exec(text.trim());
  return m && UUID.test(m[1]) ? m[1].toLowerCase() : null;
}
