"use server";

// Manage › Consumers (MESITA-5386): a thin wrapper over admin-web-list-consumers
// (every guest).

import { efInvoke } from "@/lib/supabase-ef";

/** One guest as admin-web-list-consumers returns it. */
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
  createdAt: string;
};

/** A failure keeps the EF's code. */
type Fail = { ok: false; error: string; code: string | null };

export async function listConsumers(): Promise<{ ok: true; consumers: Consumer[] } | Fail> {
  const r = await efInvoke<{ consumers?: Consumer[] }>("admin-web-list-consumers", {});
  if (!r.ok) return { ok: false, error: r.error, code: r.code };
  return { ok: true, consumers: r.data.consumers ?? [] };
}
