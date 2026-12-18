"use server";

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";
import type { TicketCursor, TicketList, TicketPage } from "./tickets-model";

/** One page of one list, every place's, newest first (admin-tickets-list). */
export async function listTickets(list: TicketList, before: TicketCursor | null = null): Promise<ActionResult<TicketPage>> {
  const r = await efInvoke<Partial<TicketPage>>("admin-tickets-list", { list, ...(before ? { before } : {}) });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, rows: r.data.rows ?? [], next: r.data.next ?? null, incomplete: r.data.incomplete === true };
}
