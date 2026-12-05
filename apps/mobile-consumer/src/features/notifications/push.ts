// WHEN THIS DEVICE REGISTERS FOR PUSH (MESITA-5626).
//
// The ask for permission has one place: "Allow notifications" on the
// Notifications screen (askForPush). Nothing else ever shows the system's
// prompt, so a guest who said no is not asked again on every launch.
//
// A member (an account past onboarding; one mid-onboarding is anonymous to
// the server, MESITA-5522) whose phone already allows notifications sends
// this install's token to consumer-push-register without a tap: when the app
// starts or the member signs in, when the phone's languages change (the
// token carries the language, MESITA-5826), and when the push service rolls
// the token. The same token and languages are sent once per run. Sign-out
// unregisters the install (../auth/session.ts); the next member registers
// again.
//
// A failed registration is reported (Sentry, name push_register) with its
// reason in `code`: the server's code, or the token call's own.

import { useLocales } from "expo-localization";
import { useEffect } from "react";

import { registerPush } from "@/lib/push";
import { report } from "@/lib/report";

type Notifications = typeof import("expo-notifications");
type Load = () => Promise<Notifications>;

const load: Load = () => import("expo-notifications");

/** The token and languages last sent in this run. Cleared when the member leaves. */
let sent: string | null = null;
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
  running = running.then(async () => {
    try {
      const Notifications = await notifications();
      if (!(await Notifications.getPermissionsAsync()).granted) return;
      const { data } = await Notifications.getExpoPushTokenAsync();
      const key = `${data}|${languages}`;
      if (key === sent) return;
      await registerPush(data);
      sent = key;
    } catch (err) {
      failed(err);
    }
  });
  return running;
}

/** "Allow notifications": the one place the system's prompt is shown. */
export async function askForPush(languages: string, notifications: Load = load): Promise<void> {
  const Notifications = await notifications();
  const current = await Notifications.getPermissionsAsync();
  const next = current.granted ? current : await Notifications.requestPermissionsAsync();
  if (!next.granted) return;
  sent = null;
  await syncPush(languages, notifications);
}

/** The member left: the next member registers afresh. */
export function forgetSentPush(): void {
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
