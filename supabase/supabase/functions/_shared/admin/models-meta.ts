// The models Mesita runs, for Admin › Settings › Places › Creation › Models
// (MESITA-7327). Read-only: each row is the value the serving code reads, so
// the page never keeps a copy. The three stored ones (models_config) change
// by SQL or a migration since the Models page left (MESITA-7319); the rest
// are constants.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { loadModelsConfig, MODERATION_MODEL } from "../core/models-config.ts";
import { ASR, LLM, TTS, TTS_VOICE_NAME } from "../reservations/reservationist/settings.ts";

export type ModelRow = { job: string; model: string; set: "stored" | "code" };

export async function modelsMeta(admin: SupabaseClient): Promise<ModelRow[]> {
  const stored = await loadModelsConfig(admin);
  return [
    { job: "Enricher", model: stored.enricherModel, set: "stored" },
    { job: "Memo", model: stored.memoModel, set: "stored" },
    { job: "Place embeddings", model: stored.embeddingModel, set: "stored" },
    { job: "Photo and text safety", model: MODERATION_MODEL, set: "code" },
    { job: "Reservation calls: the agent", model: LLM.llm, set: "code" },
    { job: "Reservation calls: the voice", model: `${TTS_VOICE_NAME} on ${TTS.model_id}`, set: "code" },
    { job: "Reservation calls: listening", model: ASR.provider, set: "code" },
  ];
}
