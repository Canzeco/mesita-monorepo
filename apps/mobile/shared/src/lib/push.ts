import { getLocales } from "expo-localization";
import { z } from "zod";

import { callEdge } from "@/lib/edge";
import { plain } from "@/lib/storage";

import { deviceLanguage } from "./i18n/language";
import { installId } from "./install";
import { thisApp } from "./other-app";

const PENDING = "mesita.push.drop";
const none = z.object({}).passthrough();

// Register and unregister take turns (MESITA-5928): an unregister waits for
// the registration already on the wire, so that registration can never land
// after it and leave the signed-out member's token on the server. Each
// unregister also starts a new epoch: a registration asked for in an earlier
// epoch is dropped unsent. From the unregister until the sign-out has dropped
// the session (resumePush), no registration is sent at all, so one asked for
// while the unregister is on the wire cannot land after it.
let epoch = 0;
let held = false;
let turn: Promise<unknown> = Promise.resolve();

function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const next = turn.then(job, job);
  turn = next.catch(() => undefined);
  return next;
}

/** The epoch a registration belongs to. Read it when the registration is asked for. */
export function pushEpoch(): number {
  return epoch;
}

/** Unregister this install while the session still exists, after any
 *  registration already sent. A failure keeps a one-install retry and does
 *  not stop sign-out. */
export function dropPushInstall(): Promise<void> {
  epoch += 1;
  held = true;
  return inTurn(async () => {
    const id = await installId();
    try {
      await callEdge("consumer-push-unregister", { install_id: id }, none, { mutation: true });
      await plain.remove(PENDING);
    } catch {
      await plain.set(PENDING, id);
    }
  });
}

/** The sign-out has dropped the session: registrations are sent again, in a
 *  new epoch, so none asked for during the sign-out is. */
export function resumePush(): void {
  epoch += 1;
  held = false;
}

/** The retry for the install whose unregister failed. No other install. It
 *  takes its turn like the rest, so asked for as a session is adopted it
 *  runs before that guest's registration, never after it (MESITA-5987).
 *  It runs as the session then signed in, and the server deletes only that
 *  guest's rows: an earlier guest's row on this install is cleared by the
 *  next registration (savePushToken), not by this call. */
export function retryDropPush(): Promise<void> {
  return inTurn(async () => {
    const pending = await plain.get(PENDING);
    if (!pending || held) return;
    try {
      await callEdge("consumer-push-unregister", { install_id: pending }, none, { mutation: true });
      await plain.remove(PENDING);
    } catch {
      // The local session is already gone or the call failed again. Try this install only, later.
    }
  });
}

/** Register this install's push token with the phone's language
 *  (MESITA-5826): its first language that has a catalog, else English. A
 *  push reads in the guest's saved language, else this one, else English.
 *  `since` is the epoch it was asked for in: after a sign-out it is not sent.
 *  True when the server took it. */
export function registerPush(token: string, since: number = epoch): Promise<boolean> {
  return inTurn(async () => {
    const trimmed = token.trim();
    if (!trimmed || held || since !== epoch) return false;
    await callEdge(
      "consumer-push-register",
      {
        install_id: await installId(),
        token: trimmed,
        locale: deviceLanguage(getLocales().map((l) => l.languageTag)),
        // Which app this is (MESITA-6834): guest notices reach Mesita, a
        // place team's reach Mesita Business.
        app: thisApp,
      },
      none,
      { mutation: true },
    );
    return true;
  });
}
