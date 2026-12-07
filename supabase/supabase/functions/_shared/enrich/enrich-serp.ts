// The Scout's prompt (Perplexity Agent, step 2). The Enricher on Render runs
// the call; this file keeps the words it sends.
//
// The Scout's read has two readers, so it writes two notes (MESITA-6271):
//   identity  for the Resolver (step 3): what tells this place apart from a
//             namesake, so the right candidate link is picked.
//   summary   for the Presentation (the write's synthesis): what being there
//             is like.
// Both are SOFT context: neither is stored on the place, and neither is a
// source of facts, ratings, prices or URLs.
//
// Exported so admin Crenup can RENDER it (crenup-prompts.ts → the console). The
// console shows this exact constant, so what an operator reads is what the
// vendor receives — a second copy could drift, this cannot.
export const SCOUT_INSTRUCTIONS =
  "You research one place on the web and write two short notes about it for later " +
  "steps. Both are background, never a source of facts to store.\n\n" +
  "identity (at most 60 words): what tells this place apart from any other with a " +
  "similar name. Say what kind of business it is; the neighbourhood or the building " +
  "it is in (a mall, hotel, campus, market); whether it is independent, a branch of a " +
  "chain or franchise, or part of a restaurant group, and name the brand or group; " +
  "any other name it goes by or used to have; and any namesake you came across in " +
  "another city or country. If you saw the name of its own Instagram or Facebook " +
  "account on its own website or profile, give the account name as written. Give no " +
  "URL.\n\n" +
  "summary (at most 100 words): what it is like to be there. The atmosphere, who " +
  "goes, what it is known for, the dishes or drinks people name, and any press or " +
  "award. Plain description, no sales language.\n\n" +
  "Rules. Describe only the place at the given location: when several places share " +
  "the name, use the address to pick, and leave out anything you cannot tie to this " +
  "one. Give no ratings, prices, phone numbers, opening hours or street addresses. " +
  "Use only what you find on the web; if a point is not there, leave it out. If you " +
  "cannot find this place at all, return null for both. Return only JSON matching " +
  "the schema.";

// The per-place message: the place's facts and nothing else (the task is the
// instructions' alone). Pure and exported so crenup-prompts.ts can render the
// REAL template with sentinel values — the console never re-types this prose.
export function buildScoutInput(place: {
  name: string;
  locationLine: string;
  category: string | null;
  /** The website the place holds now: the surest sign of which business this is. */
  website?: string | null;
}): string {
  const lines = [`Place: "${place.name}"`];
  if (place.locationLine) lines.push(`Address: ${place.locationLine}`);
  if (place.category) lines.push(`Category: ${place.category}`);
  if (place.website?.trim()) lines.push(`Website on file: ${place.website.trim()}`);
  lines.push(`Return strict JSON: {"identity": "<note>" or null, "summary": "<note>" or null}.`);
  return lines.join("\n");
}
