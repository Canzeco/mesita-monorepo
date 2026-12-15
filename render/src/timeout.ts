// Every vendor and write fetch carries a deadline, so one silent socket cannot
// hold a task until the platform's own timeout (MESITA-6149).

/** A Google call, or an OpenAI call without its own deadline. Sync and the
 *  write have theirs below. */
const FETCH_TIMEOUT_MS = 60_000;
/** Sync reads Instagram, Facebook and Google reviews through Apify before it answers. */
export const SYNC_TIMEOUT_MS = 150_000;
/** The one write: it also synthesizes the Presentation and mirrors photos into
 *  storage. Longer than the write Edge Function's ~400 s wall clock
 *  (MESITA-6260): when Render gives up, the write is already dead, so the stop
 *  it sends can never race a commit that is still landing. */
export const WRITE_TIMEOUT_MS = 420_000;

/** An abort signal that fires after `ms` (60 s by default). */
export function deadline(ms: number = FETCH_TIMEOUT_MS): AbortSignal {
  return AbortSignal.timeout(ms);
}
