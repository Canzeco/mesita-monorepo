// EVERY ERROR IS SAID (Pato, MESITA-3021: "if an error, in general, in the
// app, log the errors as a notification"). One place turns a failure into an
// error toast, and the console line beside it. Server code imports this too
// (through lib/api/_invoke.ts), so it is a no-op without `window`.

import { toast } from "./toast";
import { leaveDeadSession } from "./stale-session";
import { say } from "@/i18n/say";

/** Background calls whose failure the guest should never hear about. */
const SILENT_EFS = new Set([
  "consumer-event-track",
  "consumer-activity-track",
  "consumer-place-share-track",
  "consumer-share-open-track",
  "consumer-premier-ad-record",
  "consumer-share-code-get",
]);

/** Show `message` as an error notification. */
export function reportError(message: string, detail?: unknown): void {
  if (typeof window === "undefined") return;
  console.error("[mesita]", message, detail ?? "");
  toast.error(message);
}

/** A failed Edge Function call. A 4xx is an answer the screen handles (a
 *  place that is gone, a refused booking) and says in its own words; a
 *  network failure, an expired session or a server error is not, so it is
 *  said here, in a fixed sentence: the server's own text stays in the console. */
export function reportEFFailure(
  fn: string,
  message: string,
  status: number | null,
  code?: string | null,
): void {
  if (SILENT_EFS.has(fn)) return;
  // The add-a-place start says sign_in with a 401: the dialog asks for the
  // sign-in itself, so a dead-session redirect or toast would be wrong.
  if (status === 401 && code === "sign_in") return;
  if (status != null && status >= 400 && status < 500 && status !== 401) return;
  // A refusal that carries a code is the screen's own line to say (a money
  // refusal on a 5xx), not a second toast beside it.
  if (code && status !== 401) return;
  // A dead session goes to sign-in instead of a toast per call (MESITA-3808).
  if (status === 401 && leaveDeadSession()) return;
  const said =
    status == null
      ? "Couldn't reach Mesita. Check your connection."
      : status === 401
        ? "Your session expired. Sign in again."
        : say("me.generic");
  reportError(said, { fn, status, message });
}
