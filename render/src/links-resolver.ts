import { type LinkField } from "./links-fields.ts";

// The console's own wording: buildResolverInput in
// supabase/.../_shared/enrich/enrich-channel-discovery.ts renders this same message,
// pinned by twins.test.ts, so admin Enrichment shows what Perplexity receives.

/** The Scout's identity note as the Resolver's background, or "" without one. */
export function resolverBackground(context: string): string {
  const text = context.trim();
  return text
    ? `Identity note on the place (a guide to the candidates — never the source of a URL):\n${text.slice(0, 600)}\n\n`
    : "";
}

/** The Resolver's whole message: the place, its background, Google's links,
 *  the brand, and each field's candidate lines. */
export function resolverInput(
  place: {
    name: string;
    city: string | null;
    category: string | null;
    brand: string | null;
    context: string;
    listed?: Partial<Record<LinkField, string>>;
  },
  candidates: Partial<Record<LinkField, string[]>>,
): string {
  const where = place.city?.trim() ? ` in ${place.city.trim()}` : "";
  const kind = place.category?.trim() ? ` (category: ${place.category.trim()})` : "";
  const lists = Object.entries(candidates).map(([field, lines]) =>
    `${field} candidates:\n${(lines ?? []).join("\n")}`
  ).join("\n");
  const listed = Object.entries(place.listed ?? {}).map(([field, url]) => `- ${field}: ${url}`).join("\n");
  return `Review and select the official channels for the place "${place.name}"${where}${kind}.\n\n` +
    resolverBackground(place.context) +
    (listed ? `Google already lists these, and they stay when you return null:\n${listed}\n\n` : "") +
    (place.brand
      ? `This place is a location of the "${place.brand}" brand. If it has no account of its own, ` +
        `the brand's account is the answer, preferring this country's.\n\n`
      : "") +
    `Candidate URLs, each with its page title, description and origin when known:\n${lists}\n\n` +
    "Return strict JSON. Each value is one URL from that field's list, or null. Never invent a URL.";
}
