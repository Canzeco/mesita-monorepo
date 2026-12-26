import { UUID } from "./uuid";

/** The place in its printed QR or its link, https://rewards.mesita.ai/<place
 *  id> (docs/rewards/README.md), or null: another site's code, or a Mesita
 *  code that is not a place's (a guest's own card, a bill). Mesita Mini's
 *  scanner and its links read it here and nowhere else (MESITA-8063). */
export function readPlaceCode(text: string): string | null {
  const m = /^https:\/\/rewards\.mesita\.ai\/([^/?#]+)\/?(?:[?#].*)?$/i.exec(text.trim());
  return m && UUID.test(m[1]) ? m[1].toLowerCase() : null;
}
