// Pure embedding helpers (no HTTP / DB).
// The OpenAI embeddings call lives in embeddings-http.ts; blurb synthesis
// and persistence live in place-embeddings.ts.

// Structural type satisfied by every EF's PlaceProfileRow definition. Only the
// fields used for source-text + persistence are required; readers may carry
// arbitrary extra columns.
//
// MESITA-720: embedding source text is a short synthesized blurb (no tags).
// Inputs that feed synthesis: name · category · About · zone/city · address ·
// price_level. Tags are deliberately excluded — too noisy for EM.
export type EmbeddablePlace = {
  id: string;
  name: string;
  category: string | null;
  description: string | null;
  zone: string | null;
  city: string | null;
  address: string | null;
  price_level: number | null;
  embedding: unknown | null;
  embedding_source_text?: string | null;
};

// Deterministic fallback / facts block used when the LLM synthesizer is
// unavailable. NEVER includes tags. Order is stable.
export function placeEmbeddingFacts(v: EmbeddablePlace): string {
  const lines: string[] = [];
  lines.push(`Name: ${v.name}`);
  if (v.category) lines.push(`Category: ${v.category.replace(/_/g, " ")}`);
  const where = [v.zone, v.city].filter(Boolean).join(", ");
  if (where) lines.push(`Location: ${where}`);
  if (v.address) lines.push(`Address: ${v.address}`);
  if (v.price_level != null) lines.push(`Price level: ${v.price_level}/4`);
  if (v.description?.trim()) {
    lines.push(`About: ${v.description.trim().slice(0, 900)}`);
  }
  return lines.join("\n");
}

// pgvector accepts vectors as text literals like "[0.01,0.02,...]". We build
// that here so the .update() call sends a plain string (supabase-js doesn't
// have a vector binder).
export function vectorLiteral(v: number[]): string {
  return `[${v.map((x) => x.toFixed(6)).join(",")}]`;
}
