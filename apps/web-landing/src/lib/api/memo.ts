// Memo on the guest web (MESITA-7170, docs/chat-agent): one question, one
// answer. The server keeps nothing between turns, so the page sends the thread
// and the places already named. A visitor has no account, so Memo finds
// places and checks hours; it never books.

import type { SupabaseClient } from "@supabase/supabase-js";

import { invokeEF } from "./_invoke";

export type MemoPlace = {
  id: string;
  slug: string | null;
  name: string;
  address: string | null;
  photo: string | null;
  /** The card's facts (MESITA-7184). */
  kind?: string | null;
  hours?: unknown;
  timezone?: string | null;
  takes_reservations?: boolean;
};
export type MemoTurn = { role: "user" | "assistant"; content: string };

/** The turns the model rereads (the phone's number). */
const HISTORY_MAX = 24;

export async function askMemo(
  client: SupabaseClient,
  input: {
    query: string;
    history: readonly MemoTurn[];
    /** The map's centre: what "here" means on this page. */
    at: { lat: number; lng: number } | null;
    seen: readonly string[];
  },
): Promise<{ answer: string; places: MemoPlace[] }> {
  const got = await invokeEF<{ answer: string; places?: MemoPlace[] }>(client, "consumer-memo-ask", {
    query: input.query,
    history: input.history.slice(-HISTORY_MAX),
    ...(input.at ? { latitude: input.at.lat, longitude: input.at.lng } : {}),
    seen: input.seen,
  });
  return { answer: got.answer, places: got.places ?? [] };
}
