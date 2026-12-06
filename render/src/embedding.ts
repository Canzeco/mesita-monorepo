// vectorLiteral: twin of supabase _shared/integrations/openai/embeddings-vector.ts, pinned by twins.test.ts.
// Render writes no summary vector: the write function embeds the Presentation
// it stores (MESITA-6149), so the vector describes the profile as it lands.

export const EMBEDDING_DIMS = 1536;

export function vectorLiteral(values: number[]): string {
  return `[${values.map((value) => value.toFixed(6)).join(",")}]`;
}
