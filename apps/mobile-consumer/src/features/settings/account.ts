import { z } from "zod";

import { callEdge } from "@/lib/edge";

export async function deleteAccount(): Promise<void> {
  await callEdge("consumer-account-delete", {}, z.object({}), { mutation: true });
}
