import { unstable_cache } from "next/cache";
import { cache } from "react";

import { capabilitiesFrom, CAPABILITY_DEFAULTS, type Capabilities } from "@/lib/capabilities";
import { serverSupabase } from "@/lib/supabase/server";

// WHAT IS ON, FOR A PAGE THAT READS NO PLACE (MESITA-7724): /pricing and the
// links into the app. Server only. The answer is kept a minute for every
// visitor and read once per request, so a page and its metadata agree. Only a
// good answer is kept: a failed refresh leaves the last one in place, and a
// page that has none within 1.5 s draws the defaults.

const FN = "public-capabilities-get";
const KEPT_SECONDS = 60;
const TIMEOUT_MS = 1500;
const LOG_EVERY_MS = 60_000;

async function askServer(): Promise<Capabilities> {
  const { data, error } = await serverSupabase().functions.invoke(FN, { method: "GET" });
  if (error) throw error;
  if (!data?.ok) throw new Error(`${FN} refused`);
  return capabilitiesFrom(data.capabilities);
}

const kept = unstable_cache(askServer, ["site-capabilities"], { revalidate: KEPT_SECONDS });

let loggedAt = 0;
function logFallback(ms: number, cause: unknown): void {
  const now = Date.now();
  if (now - loggedAt < LOG_EVERY_MS) return;
  loggedAt = now;
  console.error(`[site-capabilities] ${FN} gave no answer in ${ms} ms, the defaults are drawn:`, cause instanceof Error ? cause.message : String(cause));
}

/** The five states. Never throws. */
export const siteCapabilities = cache(async (): Promise<Capabilities> => {
  const from = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timed out")), TIMEOUT_MS);
  });
  try {
    return await Promise.race([kept(), late]);
  } catch (err) {
    logFallback(Date.now() - from, err);
    return { ...CAPABILITY_DEFAULTS };
  } finally {
    clearTimeout(timer);
  }
});
