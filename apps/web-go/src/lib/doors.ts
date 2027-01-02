import { callFunction } from "./functions";

// THE DOORS: one task each (docs/future/mesita-go.md). The switch of each is
// the server's; this only reads the answer.

export type DoorName = "premier" | "vouchers" | "gifts" | "add" | "reservations";

/** The doors with no page yet. Premier's is `/premier`, Reservations'
 *  `/reservations`, a gift's `/g/<key>`. */
export const DOOR_PATHS: Readonly<Record<string, DoorName>> = {
  vouchers: "vouchers",
  add: "add",
};

/** Mesita Guide: where someone with no place chosen goes. */
export const GUIDE_URL = "https://mesita.ai";

/** The open doors. No answer reads as none: Go never sells on a guess. */
export async function openDoors(): Promise<ReadonlySet<DoorName>> {
  const answer = await callFunction<{ doors?: Partial<Record<DoorName, boolean>> }>("consumer-go-doors-get", {}, { timeoutMs: 3_000 });
  const doors = answer.ok ? answer.data.doors : undefined;
  if (!doors) return new Set();
  return new Set((Object.keys(doors) as DoorName[]).filter((d) => doors[d] === true));
}
