// vectorLiteral: twin of supabase _shared/integrations/openai/embeddings-vector.ts, pinned by twins.test.ts.
// Render writes no summary vector: the write function embeds the profile as it
// is stored (MESITA-6149). No task here calls this; it stays only while the
// _shared side names it as its twin.

/** A vector as pgvector's text literal, six decimals per value. */
export function vectorLiteral(values: number[]): string {
  return `[${values.map((value) => value.toFixed(6)).join(",")}]`;
}
