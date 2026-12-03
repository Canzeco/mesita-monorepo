// vectorLiteral: twin of supabase _shared/integrations/openai/embeddings-vector.ts, pinned by twins.test.ts.
// The summary search vector for the one write (no name vector since
// MESITA-2900: Google's name is canonical). The literal is what pgvector stores.
// A short or missing vector is omitted; it does not reject the place.

import { charge, openaiUsd } from "./cost.ts";

export const EMBEDDING_DIMS = 1536;
export const EMBEDDING_MODEL = "text-embedding-3-small";

export function embeddingFacts(place: {
  name: string;
  zone?: string | null;
  city?: string | null;
  address?: string | null;
  description?: string | null;
}): string {
  const lines = [`Name: ${place.name}`];
  const where = [place.zone, place.city].filter(Boolean).join(", ");
  if (where) lines.push(`Location: ${where}`);
  if (place.address) lines.push(`Address: ${place.address}`);
  const about = place.description?.trim() ?? "";
  if (about) lines.push(`About: ${about.slice(0, 900)}`);
  return lines.join("\n");
}

/** The vector describes the profile as it is written (MESITA-2801). The name
 *  in its facts is what the profile shows: the Mesita name, else Google's label (MESITA-2828). */
export function writtenSubject(patch: Record<string, unknown>): { name: string; facts: string } | null {
  const text = (key: string) => {
    const value = patch[key];
    return typeof value === "string" && value.trim() ? value.trim() : null;
  };
  const name = text("name") ?? text("google_name");
  if (!name) return null;
  return {
    name,
    facts: embeddingFacts({
      name,
      zone: text("zone"),
      city: text("city"),
      address: text("address"),
      description: text("description"),
    }),
  };
}

export function vectorLiteral(values: number[]): string {
  return `[${values.map((value) => value.toFixed(6)).join(",")}]`;
}

export function embeddingFields(
  summary: number[] | null,
  summaryText: string,
): Record<string, string> | null {
  if (!summary || summary.length !== EMBEDDING_DIMS) return null;
  return {
    embedding: vectorLiteral(summary),
    embedding_source_text: summaryText,
  };
}

export async function embedSummary(
  summary: string,
  apiKey: string,
): Promise<number[] | null> {
  const res = await fetch("https://api.openai.com/v1/embeddings", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ model: EMBEDDING_MODEL, input: [summary] }),
  });
  const body = await res.json().catch(() => null) as {
    data?: { embedding?: number[]; index?: number }[];
    usage?: { prompt_tokens?: number };
  } | null;
  charge("openai", openaiUsd(EMBEDDING_MODEL, body?.usage), `embed ${EMBEDDING_MODEL}`);
  if (!res.ok || !body?.data) return null;
  const byIndex = new Map(body.data.map((row) => [row.index, row.embedding ?? null]));
  return byIndex.get(0) ?? null;
}
