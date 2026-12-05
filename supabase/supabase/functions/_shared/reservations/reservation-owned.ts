// The guest's own ticket, loaded for an app door (cancel, update, confirm).
// Ownership is re-checked server-side — an id alone is never authority — and
// "doesn't exist" and "not yours" come back the same (row null), so a caller
// never leaks existence. Each door keeps its own 404 wording. A ticket booked
// in test mode (is_test, MESITA-5921) is still the guest's own: every door
// answers it like any other.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readTicket } from "./reservation-doc.ts";

export async function readOwnedTicket<
  T extends { consumer_id: string | null },
>(
  admin: SupabaseClient,
  id: string,
  userId: string,
  cols: string,
): Promise<{ row: T | null; error: string | null }> {
  const { row, error } = await readTicket<T>(admin, id, cols);
  if (error) return { row: null, error };
  if (!row || row.consumer_id !== userId) return { row: null, error: null };
  return { row, error: null };
}
