import { capPresentation } from "../discovery/presentation-cap.ts";

// How every Presentation reads (MESITA-8272). One text for both writers, Create's
// door (create-door-profile.ts) and the Enricher (enrich-synthesis.ts): the
// web place page shows the whole Presentation, so a line about the material
// behind it reaches every guest.
export const PRESENTATION_VOICE_RULE =
  "PRESENTATION VOICE (HARD RULE): a guest deciding where to go reads this " +
  "text on the place's page. Talk about the place, never about the material " +
  "you were given. Never mention sources, Google, attributes, categories, " +
  "tags, listings, amenity lists, reviews, feedback, web pages or coverage, and " +
  "never write that something is listed, noted, marked, mentioned, reported, " +
  "identified or described as: state the fact itself. \"Google attributes " +
  "indicate that it serves brunch\" becomes \"It serves brunch\"; \"Reviews " +
  "mention the salted caramel latte\" becomes \"The menu includes a salted " +
  "caramel latte\". A complaint or an accusation is one person's account, not a " +
  "fact about the place: leave it out, never state it as true. When a fact is unknown, leave it out in silence: never say that " +
  "anything is missing, unspecified, unavailable or not confirmed, and never " +
  "tell the guest to check it. End on something true about the place; when " +
  "there is nothing more to say, stop, even if the text is short.";

export type ProfileResult = {
  /** Mesita Zone (MESITA-2937): filtered by the caller through pickZone. */
  zone?: string | null;
  city?: string | null;
  /** Canonical Presentation — always English (Mesita core language). */
  description?: string | null;
  /** Mesita tags (MESITA-2790): vocabulary slugs; filtered by the caller. */
  tags?: unknown;
  /** Mesita Families (MESITA-2891): 1–7 family slugs; filtered by the caller. */
  families?: unknown;
  /** Retired (MESITA-2420). A stale reply may still carry it; it is never applied. */
  popular_times?: unknown[] | null;
};

// Coerce an LLM-produced value to usable text: a string is trimmed; an array
// of strings becomes paragraphs; a plain object's string values (a shape
// gpt-4o-mini actually emits for the description, e.g. {intro, ambiente, cocina})
// become paragraphs too, one level deep. Anything else is dropped.
// json_object mode only *describes* the schema — the model can and does
// return off-type fields, and one bad field must never throw the stage.
// A reply shaped like a JSON Schema ({type: "string", …}) carries type words
// that are not text: they are dropped too, so a bare {type: "string"} writes
// nothing and the saved Presentation stays (MESITA-8277).
const SCHEMA_TYPE_WORD = /^(string|null|array|object|number|integer|boolean)$/i;

function usableText(v: unknown): string | null {
  const t = typeof v === "string" ? v.trim() : "";
  return t && !SCHEMA_TYPE_WORD.test(t) ? t : null;
}

export function asProfileText(v: unknown): string | null {
  if (typeof v === "string") return usableText(v);
  const parts: string[] = [];
  const add = (x: unknown) => {
    const t = usableText(x);
    if (t) parts.push(t);
  };
  if (Array.isArray(v)) {
    for (const x of v) {
      if (x && typeof x === "object") Object.values(x).forEach(add);
      else add(x);
    }
  } else if (v && typeof v === "object") {
    Object.values(v).forEach(add);
  }
  return parts.length > 0 ? parts.join("\n\n") : null;
}

// Ensure the Presentation is readable paragraphs, not one mambo-jumbo block.
// - Collapse runs of whitespace inside a paragraph.
// - Normalize any mix of single/double newlines into blank-line breaks.
// - If the model still returned one wall of text, split on sentence ends into
//   ~2–4 sentence paragraphs (skips short blurbs that don't need splitting).
export function formatDescriptionParagraphs(raw: string): string {
  const trimmed = raw.replace(/\r\n/g, "\n").trim();
  if (!trimmed) return "";

  // Prefer blank-line breaks; if the model only used single newlines, those
  // become paragraphs too. Collapse soft wraps inside a paragraph last.
  let paragraphs = trimmed.split(/\n\s*\n+/).map((p) => p.trim()).filter(Boolean);
  if (paragraphs.length === 1 && /\n/.test(paragraphs[0])) {
    paragraphs = paragraphs[0].split(/\n+/).map((p) => p.trim()).filter(Boolean);
  }
  paragraphs = paragraphs.map((p) =>
    p.replace(/[ \t]*\n[ \t]*/g, " ").replace(/[ \t]+/g, " ").trim()
  ).filter(Boolean);

  // Still one block and long enough → sentence-pack into paragraphs.
  if (paragraphs.length === 1 && paragraphs[0].length > 280) {
    const sentences = paragraphs[0]
      .match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g)
      ?.map((s) => s.trim())
      .filter(Boolean) ?? [paragraphs[0]];
    if (sentences.length >= 3) {
      const packed: string[] = [];
      for (let i = 0; i < sentences.length; i += 3) {
        packed.push(sentences.slice(i, i + 3).join(" "));
      }
      paragraphs = packed;
    }
  }

  return paragraphs.join("\n\n");
}

// Apply the synthesized profile onto the place update object (mutates it).
// Only sets a field when synthesis actually produced a usable value.
export function applyProfileToUpdate(
  update: Record<string, unknown>,
  parsed: ProfileResult,
  presentationMax?: number,
): void {
  // Location is Google's structured response. Synthesis may read those facts
  // as input for Presentation. It does not write city or address; the Mesita
  // Zone is landed by the caller through pickZone (MESITA-2937).
  // Canonical Presentation — English only (MESITA-939). Spanish TMS later.
  const description = asProfileText(parsed.description);
  if (description) {
    // Cut at a sentence, never mid-word (MESITA-2641).
    update.description = capPresentation(formatDescriptionParagraphs(description), presentationMax);
  }
  // products.menu is not synthesised — the website (its only source) is not
  // scraped. Existing menus on the place are left untouched.
  // popular_times is not synthesised either (MESITA-2420): the model could only
  // guess busy hours from review text, under a card that says "From Google".
}
