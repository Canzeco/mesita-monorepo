"use server";

// Objects › Consumers (MESITA-5386): a thin wrapper over admin-consumers-list
// (every guest, closed accounts included).

import { efInvoke } from "@/lib/supabase-ef";

/** One guest as admin-consumers-list returns it. */
export type Consumer = {
  id: string;
  name: string;
  code: string | null;
  email: string | null;
  phone: string | null;
  instagram: string | null;
  plan: "free" | "premium";
  /** Places this guest manages on Mesita Business. */
  managesPlaces: number;
  isTest: boolean;
  /** How the account signs in: apple, google, phone, email. */
  signIn: string[];
  /** Reservations used this month (Mexico City's), every change counted. */
  reservationsUsed: number;
  /** The most this guest may use in a month; null = the limit is off. */
  reservationCap: number | null;
  /** When the account was closed; null while it is open. */
  closedAt: string | null;
  createdAt: string;
};

/** A failure keeps the EF's code. */
type Fail = { ok: false; error: string; code: string | null };

export async function listConsumers(): Promise<{ ok: true; consumers: Consumer[] } | Fail> {
  const r = await efInvoke<{ consumers?: Consumer[] }>("admin-consumers-list", {});
  if (!r.ok) return { ok: false, error: r.error, code: r.code };
  return { ok: true, consumers: r.data.consumers ?? [] };
}

/** What closing a guest answers: closed, or warned about locked credit Mesita still owes them. */
export type CloseConsumerResult =
  | { ok: true; mode: "soft" | "hard" }
  | { ok: false; error: string; code: string | null; refunds?: { currency: string; amount_cents: number }[] };

/** Admin › Objects › Consumers › Delete account (MESITA-7377): the guest's own close, run by an admin. */
export async function closeConsumer(consumerId: string, confirmUnpaidRefund: boolean): Promise<CloseConsumerResult> {
  const r = await efInvoke<{ mode: "soft" | "hard" }>("admin-consumer-delete", { consumerId, confirmUnpaidRefund });
  if (r.ok) return { ok: true, mode: r.data.mode };
  const refunds = (r.data as { refunds?: { currency: string; amount_cents: number }[] } | null)?.refunds;
  return { ok: false, error: r.error, code: r.code, ...(refunds ? { refunds } : {}) };
}
