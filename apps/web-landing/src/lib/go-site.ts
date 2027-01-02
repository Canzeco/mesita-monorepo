import { serverSupabase } from "@/lib/supabase/server";

// MESITA GO, go.mesita.ai (MESITA-8275): one task in the browser, with no app.
// Reserve leads there while its Reservations door is open on the server
// (`consumer-go-doors-get`), and asks for the app while it is closed.

const KEEP_MS = 30_000;
const WAIT_MS = 1_500;
let kept: { open: boolean; at: number } | null = null;

/** Whether Go takes requests for a table. Server only, kept half a minute in
 *  this server's memory. No answer reads as closed. */
export async function goReservationsOpen(): Promise<boolean> {
  if (kept && Date.now() - kept.at < KEEP_MS) return kept.open;
  const { data, error } = await serverSupabase().functions.invoke("consumer-go-doors-get", { body: {}, signal: AbortSignal.timeout(WAIT_MS) });
  kept = { open: !error && data?.ok === true && data.doors?.reservations === true, at: Date.now() };
  return kept.open;
}
