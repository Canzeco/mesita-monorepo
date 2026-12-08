// WHEN THIS DEVICE REGISTERS FOR PUSH (MESITA-5626).
//
// The ask for permission has one place: "Allow notifications" on the
// Notifications screen (askForPush). Nothing else ever shows the system's
// prompt, so a guest who said no is not asked again on every launch.
//
// A member (an account past onboarding; one mid-onboarding is anonymous to
// the server, MESITA-5522) whose phone already allows notifications sends
// this install's token to consumer-push-register without a tap: when the app
// starts or the member signs in, when the app comes back to the front (a
// guest who turned notifications on in the phone's Settings, MESITA-5928),
// when the phone's languages change (the token carries the language,
// MESITA-5826), and when the push service rolls the token. The same token and
// languages are sent once per run. Sign-out unregisters the install
// (../auth/session.ts) after any registration already sent, and drops the
// ones still waiting (@/lib/push); the next member registers again.
//
// A failed registration, or a failed "Allow notifications", is reported
// (Sentry, name push_register) with its reason in `code`: the server's code,
// or the token call's own.
//
// "Allow notifications" shows only while the phone can still ask
// (pushPermission). Once the guest said no, the phone never shows its prompt
// again: Notifications points to the phone's Settings instead (MESITA-5992).
// A tapped push opens Notifications (useOpenTappedPush); the push carries no
// link (_shared/notifications/push.ts).

import { useLocales } from "expo-localization";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { pushEpoch, registerPush } from "@/lib/push";
import { report } from "@/lib/report";

type Notifications = typeof import("expo-notifications");
type Load = () => Promise<Notifications>;

const load: Load = () => import("expo-notifications");

/** The token and languages last sent in this run. Cleared when the member leaves. */
let sent: string | null = null;
/** Moves on each forgetSentPush: a registration asked for before it neither
 *  runs nor marks itself sent. */
let generation = 0;
/** One registration at a time, in order. */
let running: Promise<void> = Promise.resolve();

function reason(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" && /^[\w.:-]{1,80}$/.test(code) ? code : "unknown";
}

function failed(err: unknown): void {
  report(err, { name: "push_register", code: reason(err) });
}

/** Send this install's token when the phone already allows notifications.
 *  Never asks. `languages` is the phone's list, so a change sends again.
 *  A failure is reported and does not throw. */
export function syncPush(languages: string, notifications: Load = load): Promise<void> {
  const asked = generation;
  const since = pushEpoch();
  running = running.then(async () => {
    try {
      if (asked !== generation) return;
      const Notifications = await notifications();
      if (!(await Notifications.getPermissionsAsync()).granted) return;
      const { data } = await Notifications.getExpoPushTokenAsync();
      const key = `${data}|${languages}`;
      if (key === sent) return;
      const taken = await registerPush(data, since);
      if (taken && asked === generation) sent = key;
    } catch (err) {
      failed(err);
    }
  });
  return running;
}

/** Where this phone stands: notifications allowed; the prompt can still be
 *  shown ("ask"); or only the phone's Settings can turn them on. */
export type PushPermission = "granted" | "ask" | "settings";

function permissionOf(p: { granted: boolean; canAskAgain?: boolean }): PushPermission {
  if (p.granted) return "granted";
  return p.canAskAgain === false ? "settings" : "ask";
}

/** Read without asking. A failure reads "ask": the button stays. */
export async function pushPermission(notifications: Load = load): Promise<PushPermission> {
  try {
    return permissionOf(await (await notifications()).getPermissionsAsync());
  } catch {
    return "ask";
  }
}

/** "Allow notifications": the one place the system's prompt is shown. Says
 *  where the phone stands after it. A failure is reported, reads "ask" and
 *  does not throw. */
export async function askForPush(languages: string, notifications: Load = load): Promise<PushPermission> {
  try {
    const Notifications = await notifications();
    const current = await Notifications.getPermissionsAsync();
    const next = current.granted ? current : await Notifications.requestPermissionsAsync();
    // A no right after the prompt: only the phone's Settings can say yes now.
    if (!next.granted) return next.canAskAgain === true ? "ask" : "settings";
  } catch (err) {
    failed(err);
    return "ask";
  }
  sent = null;
  await syncPush(languages, notifications);
  return "granted";
}

/** The member left: the next member registers afresh, and a registration
 *  still waiting from before cannot mark the next one as sent. */
export function forgetSentPush(): void {
  generation += 1;
  sent = null;
}

/** The phone's languages, as one string that changes when they do. */
export function usePhoneLanguages(): string {
  return useLocales()
    .map((l) => l.languageTag)
    .join(",");
}

/** Root layout: keeps a member's token on the server for as long as the app runs. */
export function useRegisterPush(member: boolean): void {
  const languages = usePhoneLanguages();
  useEffect(() => {
    if (!member) forgetSentPush();
    else void syncPush(languages);
  }, [member, languages]);

  // Back from the phone's Settings with notifications turned on: registered
  // now, not at the next launch.
  useEffect(() => {
    if (!member) return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void syncPush(languages);
    });
    return () => sub.remove();
  }, [member, languages]);

  useEffect(() => {
    if (!member) return;
    let live = true;
    let stop: (() => void) | null = null;
    let device: string | null = null;
    load()
      .then((Notifications) => {
        if (!live) return;
        // getExpoPushTokenAsync fires this listener too: only a token that
        // differs from one already seen is a roll.
        const sub = Notifications.addPushTokenListener((token) => {
          const data = String(token.data);
          const rolled = device !== null && device !== data;
          device = data;
          if (rolled) {
            sent = null;
            void syncPush(languages);
          }
        });
        stop = () => sub.remove();
      })
      .catch(failed);
    return () => {
      live = false;
      stop?.();
    };
  }, [member, languages]);
}

/** A push tapped before this run handled it; opened once the app is ready. */
let handledTap: string | null = null;

/** Root layout: a tapped push opens Notifications, from a running app or a
 *  cold start, once `ready` (a member, the navigator up). */
export function useOpenTappedPush(ready: boolean): void {
  const router = useRouter();
  // The tap waiting to be opened; `taps` moves so the effect below runs.
  const pending = useRef(false);
  const [taps, setTaps] = useState(0);

  useEffect(() => {
    let live = true;
    let stop: (() => void) | null = null;
    load()
      .then(async (Notifications) => {
        if (!live) return;
        // Cleared once taken, so a reload of the app does not open it again.
        const take = (id: string) => {
          if (id === handledTap) return;
          handledTap = id;
          pending.current = true;
          setTaps((n) => n + 1);
          void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
        };
        const sub = Notifications.addNotificationResponseReceivedListener((r) => take(r.notification.request.identifier));
        stop = () => sub.remove();
        const last = await Notifications.getLastNotificationResponseAsync();
        if (live && last) take(last.notification.request.identifier);
      })
      .catch(failed);
    return () => {
      live = false;
      stop?.();
    };
  }, []);

  useEffect(() => {
    if (!ready || !pending.current) return;
    pending.current = false;
    router.push("/me/notifications");
  }, [ready, taps, router]);
}
