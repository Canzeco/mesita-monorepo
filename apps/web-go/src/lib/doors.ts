import { readSupabaseEnv } from "./supabase/env";

// THE DOORS: one task each (docs/future/mesita-go.md). The switch of each is
// the server's; this only reads the answer.

export type DoorName = "premier" | "vouchers" | "gifts" | "add" | "reservations";

/** Each door's address. A gift's is `/g/<key>`. */
export const DOOR_PATHS: Readonly<Record<string, DoorName>> = {
  premier: "premier",
  vouchers: "vouchers",
  add: "add",
  reservations: "reservations",
};

/** Mesita Guide: where someone with no place chosen goes. */
export const GUIDE_URL = "https://mesita.ai";

const TIMEOUT_MS = 3_000;

/** The open doors. No answer reads as none: Go never sells on a guess. */
export async function openDoors(): Promise<ReadonlySet<DoorName>> {
  const { url, publishableKey } = readSupabaseEnv();
  try {
    const res = await fetch(`${url}/functions/v1/consumer-go-doors-get?forceFunctionRegion=us-west-2`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: publishableKey, Authorization: `Bearer ${publishableKey}` },
      body: "{}",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = (await res.json()) as { ok?: boolean; doors?: Partial<Record<DoorName, boolean>>; request_id?: string } | null;
    if (!res.ok || data?.ok !== true || !data.doors) {
      console.error("[go] consumer-go-doors-get refused", { status: res.status, request_id: data?.request_id ?? null });
      return new Set();
    }
    const doors = data.doors;
    return new Set((Object.keys(doors) as DoorName[]).filter((d) => doors[d] === true));
  } catch (err) {
    console.error("[go] consumer-go-doors-get did not answer", err instanceof Error ? err.name : "unknown");
    return new Set();
  }
}
