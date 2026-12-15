import i18n from "./config";

/** A code-to-sentence map read from the catalogs (MESITA-5833): each code
 *  names a catalog key, and reading `map[code]` returns that key's sentence
 *  in the language on screen at that moment. A code with no key reads
 *  undefined, as a plain record would, so `map[code] ?? fallback` holds. */
export function catalogMap(keys: Record<string, string>): Record<string, string> {
  const map: Record<string, string> = {};
  for (const [code, key] of Object.entries(keys)) {
    Object.defineProperty(map, code, { enumerable: true, get: () => i18n.t(key) });
  }
  return map;
}
