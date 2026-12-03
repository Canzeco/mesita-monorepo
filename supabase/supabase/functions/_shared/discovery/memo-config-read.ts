// Memo's configuration read, for supabase-edgefunc-get-memo-config: greeting,
// Chat persona and model from app_config in one read, defaults on failure
// (MESITA-5448).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { loadModelsConfig } from "../core/models-config.ts";
import { normalizeMemoConfig } from "./memo-config.ts";
import { normalizeDiscoveryConfig } from "./discovery-config.ts";
import { errorMessage } from "../core/errors.ts";

export async function readMemoConfig(
  ctx: { admin: SupabaseClient; callerName: string },
): Promise<Response> {
  const { admin, callerName } = ctx;
  // Config is Memo's floor, not its ceiling: an unreadable row degrades to
  // defaults (null persona → in-code prompt, null model → caller default)
  // instead of failing the turn.
  const fallback = {
    ok: true,
    greeting: null,
    instructions: null,
    model: null,
    caller: callerName,
  };

  try {
    const [{ data, error }, models] = await Promise.all([
      admin
        .from("app_config")
        .select(
          "memo_config, discovery_config",
        )
        .eq("id", 1)
        .maybeSingle(),
      loadModelsConfig(admin),
    ]);
    if (error || !data) {
      if (error) console.error("[get-memo-config] read:", error.message);
      return json(fallback);
    }

    const memo = normalizeMemoConfig(
      (data as { memo_config?: unknown }).memo_config,
    );
    const discovery = normalizeDiscoveryConfig(
      (data as { discovery_config?: unknown }).discovery_config,
    );
    const greeting = memo.greeting.trim();
    const chatPrompt = discovery.chat.prompt.trim();
    // A blank box is the in-code default, never the leftover
    // memo_config.instructions persona, which predates the pipelines.
    const instructions = chatPrompt;
    return json({
      ok: true,
      greeting: greeting.length > 0 ? greeting : null,
      instructions: instructions.length > 0 ? instructions : null,
      model: models.memoModel,
      caller: callerName,
    });
  } catch (e) {
    console.error("[get-memo-config] threw:", errorMessage(e));
    return json(fallback);
  }
}
