// WHEN THIS DEVICE REGISTERS FOR PUSH (MESITA-5626).
//
// The ask for permission has one button: "Allow notifications"
// (components/allow-push.tsx), on Notifications and on Reserve (askForPush). Nothing else ever shows the system's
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
// link (_shared/notifications/push.ts). A bid push to a place's team
// (MESITA-6545) carries its place and bid ids instead, and opens Business ›
// Bids on that bid (tappedPushPath). Each app opens its own pages in place
// and the other app's in that app (tapOpens, docs/mobile-app/two-apps.md).
// Mesita Business registers any signed-in account: a place's owner need not
// have finished the guest profile (MESITA-6840).

import { useLocales } from "expo-localization";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { features } from "@/lib/app-features";
import { businessWebUrl, openOtherApp, thisApp, type App } from "@/lib/other-app";
import { pushEpoch, registerPush } from "@/lib/push";
import { report } from "@/lib/report";
import { UUID } from "@/lib/uuid";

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
export async function pushPermission(): Promise<PushPermission> {
  try {
    return permissionOf(await (await load()).getPermissionsAsync());
  } catch {
    return "ask";
  }
}

/** "Allow notifications": the one button that shows the system's prompt. Says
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

/** Root layout: keeps a member's token on the server for as long as the app
 *  runs. Mesita passes a member; Mesita Business any signed-in account. */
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

/** Where a tapped push opens, from its data: a team's bid push (MESITA-6545,
 *  kind bid_team with a place id and a bid id) opens Business › Activity › Bids
 *  on that bid, in the Mesita Business app or on its web, by /bids, which
 *  redirects there: an older Business build answers a live bid only at /bids
 *  (MESITA-7738); a guest's bid push (MESITA-6767: kind bid_ended, or a won bid's
 *  credit_arrived, with a bid id) opens the bid's ticket; a push with a refund
 *  id (MESITA-7131) opens that Refund; bids_open (MESITA-7607) opens Send a
 *  bid, or Buy Credits while bids are off; every other push
 *  opens Notifications. A route by its text only: this
 *  layer does not import the Business screens. */
function tappedPushPath(data: unknown): string {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  if (d.kind === "bid_team" && typeof d.place_id === "string" && UUID.test(d.place_id)
    && typeof d.bid_id === "string" && UUID.test(d.bid_id)) {
    return `/business/place/${d.place_id}/bids?open=${d.bid_id}`;
  }
  if (features.bidTickets && (d.kind === "bid_ended" || d.kind === "credit_arrived") && typeof d.bid_id === "string" && UUID.test(d.bid_id)) {
    return `/tickets/bid?id=${d.bid_id}`;
  }
  // MESITA-7131: locked credit and every notice of a Refund open it.
  if (typeof d.refund_id === "string" && UUID.test(d.refund_id)) return `/tickets/refund?id=${d.refund_id}`;
  // MESITA-7607: bids opened, Send a bid; Buy Credits while bids are off. Mesita
  // Wallet never had bids.
  if (features.bidTickets && d.kind === "bids_open") return features.bids ? "/pay/bid" : "/pay/places?door=prepay";
  return "/me/notifications";
}

/** Whether a tapped push's page is this app's, or the other app's with the
 *  web page to show when that app is not installed (MESITA-6840). The guest
 *  web has no Me pages, so a guest's push falls back to the site's home. */
function tapOpens(path: string, app: App): { here: true } | { here: false; web: string } {
  const businessPage = path.startsWith("/business/");
  if (businessPage === (app === "business")) return { here: true };
  return { here: false, web: businessPage ? businessWebUrl(path) : "https://mesita.ai" };
}

/** Root layout: a tapped push opens where tappedPushPath says (Notifications,
 *  or Business › Bids for a team's bid push), from a running app or a cold
 *  start, once `ready` (a member, the navigator up). */
export function useOpenTappedPush(ready: boolean): void {
  const router = useRouter();
  // Where the tap waiting to be opened goes; `taps` moves so the effect below runs.
  const pending = useRef<string | null>(null);
  const [taps, setTaps] = useState(0);

  useEffect(() => {
    let live = true;
    let stop: (() => void) | null = null;
    load()
      .then(async (Notifications) => {
        if (!live) return;
        // Cleared once taken, so a reload of the app does not open it again.
        type Response = { notification: { request: { identifier: string; content: { data?: unknown } } } };
        const take = (r: Response) => {
          const id = r.notification.request.identifier;
          if (id === handledTap) return;
          handledTap = id;
          pending.current = tappedPushPath(r.notification.request.content.data);
          setTaps((n) => n + 1);
          void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
        };
        const sub = Notifications.addNotificationResponseReceivedListener((r) => take(r));
        stop = () => sub.remove();
        const last = await Notifications.getLastNotificationResponseAsync();
        if (live && last) take(last);
      })
      .catch(failed);
    return () => {
      live = false;
      stop?.();
    };
  }, []);

  useEffect(() => {
    if (!ready || !pending.current) return;
    const path = pending.current;
    pending.current = null;
    // A team's bid push is Mesita Business's page, a guest's push Mesita's
    // (docs/mobile-app/two-apps.md): in place, or in the other app.
    const opens = tapOpens(path, thisApp);
    if (opens.here) router.push(path as Parameters<typeof router.push>[0]);
    else void openOtherApp(path, opens.web);
  }, [ready, taps, router]);
}
