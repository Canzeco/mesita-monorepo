import * as AppleAuthentication from "expo-apple-authentication";
import * as Crypto from "expo-crypto";
import * as Linking from "expo-linking";

import type { CapabilityName } from "@/generated/shared/capabilities";
import { onRefusal, type Refusal } from "@/lib/edge";
import { askProvider, openedAt, providerReturn } from "@/lib/provider-page";
import { dropPushInstall, resumePush, retryDropPush } from "@/lib/push";
import { followDevice, forgetReads, keepReads } from "@/lib/query";
import { report } from "@/lib/report";
import { dropSession, followAppState, storedGuestId, supabase } from "@/lib/supabase";

import { recordSignIn } from "./api";
import { cachedCapabilities, rereadMyProfile } from "./queries";
import { clearShareClaim, readShareClaim } from "./share";
import { rememberSignWay, type SignWay } from "./sign-headline";
import { getSession, setSession, tellLeft } from "./store";
import { forgetTarget, peekTarget, rememberTarget, settleTarget } from "./target";
import i18n from "@/lib/i18n/config";

// What moves the session. Screens call these; nothing else does.

const STORAGE_MS = 5000;

/** A phone sign-in Auth took whose second step failed (MESITA-6318). */
let unfinished: { guestId: string; phone: string } | null = null;

/** The session is the guest's: their reads come back, and an unregister an
 *  earlier sign-out could not send is retried, ahead of this guest's own
 *  registration (MESITA-5987). */
async function adopt(guestId: string): Promise<void> {
  await keepReads(guestId).catch(() => undefined);
  void retryDropPush();
  setSession({ guestId });
}

/** Read the device's own storage, with no network. If it has not answered in
 *  five seconds the app opens as anonymous and adopts a late session. */
export async function start(): Promise<void> {
  const settle = () => {
    if (getSession().settled) return;
    settleTarget(getSession().guestId !== null);
    setSession({ settled: true });
  };
  const slow = setTimeout(() => {
    report(new Error("storage_slow"), { name: "storage_slow" });
    settle();
  }, STORAGE_MS);
  try {
    await comeBack();
    const guestId = await storedGuestId();
    // A sign-in finished while a slow storage was still answering wins.
    if (guestId && getSession().guestId === null) {
      await adopt(guestId);
      if (getSession().settled) settleTarget(true);
    }
  } catch (err) {
    report(err);
  } finally {
    clearTimeout(slow);
    settle();
  }
}

/** Everything that listens for as long as the app runs. */
export function listen(): () => void {
  const { data } = supabase.auth.onAuthStateChange((event) => {
    // Auth itself refused the session. An explicit sign-out clears first.
    if (event === "SIGNED_OUT" && getSession().guestId !== null) void expire();
  });
  const stops = [followAppState(), followDevice(), onRefusal(hear), () => data.subscription.unsubscribe()];
  return () => stops.forEach((stop) => stop());
}

export function hear(refusal: Refusal): void {
  if (refusal.code === "update_app") setSession({ updateRequired: true });
  else if (refusal.code === "not_available") void rereadCapabilities(refusal.capability);
  else if (refusal.code === "session" && getSession().guestId !== null) void expire();
  // google_only is the Business door's (docs/mobile-app/business-side.md): the session is alive.
}

/** The refusals already answered with a re-read, so a server that refuses
 *  while the profile still says "on" is asked once, not on every tap. */
const reread = new Set<CapabilityName>();

/** A door said its product is off while this phone still draws it
 *  (MESITA-7724): the profile is read again, and the product goes. */
async function rereadCapabilities(capability: CapabilityName): Promise<void> {
  const { guestId } = getSession();
  if (guestId === null || reread.has(capability) || !cachedCapabilities(guestId)[capability]) return;
  reread.add(capability);
  try {
    const profile = await rereadMyProfile(guestId);
    // Known off now: once it is on again, the next refusal is heard again.
    if (profile.capabilities?.[capability] === false) reread.delete(capability);
  } catch {
    reread.delete(capability);
  }
}

async function leave(notice: string | null): Promise<void> {
  const { guestId } = getSession();
  unfinished = null;
  reread.clear();
  setSession({ guestId: null, onboarded: true, notice });
  // MESITA-7728: what a feature kept in memory for this guest goes with them.
  tellLeft();
  settleTarget(false);
  await forgetReads(guestId);
  await dropSession();
}

/** The one way out in progress: a refusal heard during a sign-out, or twice,
 *  joins it instead of starting another. */
let leaving: Promise<void> | null = null;

/** Unregisters this install first, after any registration already on the
 *  wire, so the server keeps no token of this member (MESITA-5928). No
 *  registration is sent until the session is gone. An unregister that fails
 *  is retried at the next sign-in, and that guest's registration takes the
 *  device from every other guest on the server (MESITA-5987). */
function leaveWithPush(notice: string | null): Promise<void> {
  if (leaving) return leaving;
  leaving = (async () => {
    try {
      await dropPushInstall().catch(() => undefined);
      await leave(notice);
    } finally {
      resumePush();
      leaving = null;
    }
  })();
  return leaving;
}

/** The session died: anonymous again, sign-in says why, and this install
 *  stops getting the guest's pushes (MESITA-5987). */
export function expire(): Promise<void> {
  return leaveWithPush(i18n.t("signIn.signedOut"));
}

export async function signOut(): Promise<void> {
  forgetTarget();
  await leaveWithPush(null);
}

export async function sendCode(phone: string) {
  return (await supabase.auth.signInWithOtp({ phone })).error;
}

/** Me › Phone (MESITA-5349): Auth texts a code to the
 *  number already saved on the profile, a "phone_change". */
export async function sendPhoneChange(phone: string) {
  return (await supabase.auth.updateUser({ phone })).error;
}

/** The typed code makes it the account's number: Verified, and a way in. */
export async function verifyPhoneChange(phone: string, token: string) {
  return (await supabase.auth.verifyOtp({ phone, token, type: "phone_change" })).error;
}

/** Check the code, then make the guest's row. A code is spent once it is
 *  right, so after a failed second step Verify runs that step again for the
 *  same number instead of the code (MESITA-6318). */
export async function verifyCode(phone: string, token: string) {
  if (unfinished?.phone === phone) return finish(unfinished.guestId, "phone", phone);
  unfinished = null;
  const { data, error } = await supabase.auth.verifyOtp({ phone, token, type: "sms" });
  if (error) return error;
  return finish(data.user?.id ?? null, "phone", phone);
}

/** What a provider sign-in ends in: signed in (null), the guest closed the
 *  sheet ("cancelled", nothing to say), or a refusal. */
export type ProviderOutcome = Error | "cancelled" | null;

/** Continue with Apple (MESITA-5405): the system's Apple sheet, then its
 *  signed token becomes the session. iOS only. The nonce Apple signs is the
 *  hash of the one Supabase checks. */
export async function signInWithApple(): Promise<ProviderOutcome> {
  const raw = Crypto.randomUUID();
  const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, raw);
  let token: string | null;
  try {
    const credential = await AppleAuthentication.signInAsync({
      // The email only: onboarding asks the name itself, so Apple's name
      // sheet would ask for one nothing keeps (MESITA-5987).
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce: hashed,
    });
    token = credential.identityToken;
  } catch (err) {
    if ((err as { code?: string }).code === "ERR_REQUEST_CANCELED") return "cancelled";
    return err instanceof Error ? err : new Error("apple");
  }
  if (!token) return new Error("apple");
  const { data, error } = await supabase.auth.signInWithIdToken({ provider: "apple", token, nonce: raw });
  if (error) return error;
  return finish(data.user?.id ?? null, "apple");
}

/** Continue with Google (MESITA-5405): Supabase's Google sign-in in the
 *  system's browser sheet, the web's provider and account chooser. It comes
 *  back to <scheme>://auth/callback with a code (PKCE), which the sheet hands
 *  here; links.ts ignores that address if the system opens the app with it. */
export async function signInWithGoogle(): Promise<ProviderOutcome> {
  const redirectTo = Linking.createURL("auth/callback");
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo, skipBrowserRedirect: true, queryParams: { prompt: "select_account" } },
  });
  if (error) return error;
  const back = await askProvider(data.url, redirectTo, peekTarget());
  return back ? takeGoogle(back.url) : "cancelled";
}

/** Google's answer, in the address it came back to: the code is the session. */
async function takeGoogle(url: string): Promise<ProviderOutcome> {
  const back = new URL(url);
  if (back.searchParams.get("error") === "access_denied") return "cancelled";
  const code = back.searchParams.get("code");
  if (!code) return new Error(back.searchParams.get("error_description") ?? "google");
  const exchanged = await supabase.auth.exchangeCodeForSession(code);
  if (exchanged.error) return exchanged.error;
  return finish(exchanged.data.user?.id ?? null, "google");
}

/** What a browser starts with (MESITA-8141): Google's answer, since its page
 *  replaced this one, or the link it was opened at. A phone has neither here. */
async function comeBack(): Promise<void> {
  const back = providerReturn();
  const opened = openedAt();
  // A visitor who opened a link signs in and lands on it.
  if (!back && opened) rememberTarget(opened);
  if (!back) return;
  // Settled as a visitor first, so the path they were on the way to is kept.
  settleTarget(false);
  if (back.target) rememberTarget(back.target);
  const outcome = await takeGoogle(back.url).catch((err: Error) => err);
  if (!(outcome instanceof Error)) return;
  report(outcome, { name: "signin_google" });
  setSession({ notice: i18n.t("signIn.providerUnfinished") });
}

/** Sign in as Business (docs/mobile-app/business-side.md): Google, then the Business side, not Home.
 *  Onboarding is not asked on this way in until the guest side opens. */
export async function signInAsBusiness(): Promise<ProviderOutcome> {
  rememberTarget("/business");
  const outcome = await signInWithGoogle();
  if (outcome !== null) forgetTarget();
  return outcome;
}

/** Business's email code, step one (MESITA-7582, the web's EmailCodeSignIn,
 *  MESITA-7565): Auth mails an 8-digit code; a new email makes the account.
 *  The Business frame is where the sign-in lands. */
export async function sendBusinessEmailCode(email: string) {
  return (await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } })).error;
}

/** Step two: the code proves the inbox, which the Business door trusts
 *  (isBusinessAccount), then the guest's row is made as every way in does. */
export async function verifyBusinessEmailCode(email: string, token: string): Promise<Error | null> {
  rememberTarget("/business");
  const { data, error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
  if (error) {
    forgetTarget();
    return error;
  }
  const outcome = await finish(data.user?.id ?? null, "email");
  if (outcome !== null) forgetTarget();
  return outcome;
}

/** Every way in ends here: make the guest's row, then adopt the session.
 *  The way it came in by is this install's "Last used" from now on. A failed
 *  second step is the sign-in's error, reported, never a signed-in app with
 *  no account behind it (MESITA-6318: the app went on signed out, silently). */
async function finish(guestId: string | null, way: SignWay | "email", phone?: string) {
  if (!guestId) return new Error("token");
  // The guest app's "Last used" tag names its own three ways; an email code
  // is Business's only (MESITA-7582).
  if (way !== "email") await rememberSignWay(way);
  // The share link this install opened goes with the first sign-in the
  // server takes, then is gone (MESITA-5060).
  const share = await readShareClaim();
  let signedIn: { onboarded: boolean };
  try {
    signedIn = await recordSignIn(share);
  } catch (err) {
    report(err, { name: "sign_in_record", way });
    if (phone) unfinished = { guestId, phone };
    return err instanceof Error ? err : new Error("sign_in");
  }
  unfinished = null;
  if (share) await clearShareClaim();
  settleTarget(true);
  setSession({ notice: null, onboarded: signedIn.onboarded });
  await adopt(guestId);
  return null;
}
