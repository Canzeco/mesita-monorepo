import { checkBotId } from "botid/server";

/** Whether Vercel BotID reads this post as a person's. A check that fails
 *  reads as no: the page then offers the app. Server only. */
export async function isHuman(): Promise<boolean> {
  try {
    return !(await checkBotId({ advancedOptions: { checkLevel: "basic" } })).isBot;
  } catch (err) {
    console.error("[go] botid_failed", err instanceof Error ? err.name : "unknown");
    return false;
  }
}
