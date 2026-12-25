// A card changed: tell the wallets that hold it (MESITA-7706).
//
// Called, in the background, by every door that changes a card: a visit
// counted, the card filled, the reward given, the guest left or came back. A
// stamp from anywhere else (the Story stamp, MESITA-7771) calls it the same
// way. It never fails its caller and never waits for it.
//
// Apple: an empty push to each phone registered for the card, over a
// connection opened with the Pass Type ID certificate; the phone then asks
// "what changed" and fetches the pass (pass-apple-service.ts). A phone Apple
// says is gone (410) is unregistered.
// Google: the card's object is replaced, and Google carries it to the phone.
// Most cards are in no Google Wallet, and Google answers 404 for those.
//
// A wallet whose secrets are not set is skipped in silence: the doors
// already say why (pass-config.ts).
//
// NEVER RUN against Apple or Google: neither account exists yet
// (MESITA-7734, MESITA-7735). The connection with a client certificate is
// Deno.createHttpClient, which the Edge runtime may not offer; without it
// the push is skipped and logged, and a pass still updates when its guest
// pulls it down in Wallet.

import { runInBackground } from "../core/background.ts";
import { cardCodeSecret } from "./card-code.ts";
import { cardPictureWhenReady, pictureDeps } from "./card-picture-store.ts";
import type { AppleSigner } from "./pass-apple-sign.ts";
import { readPassDevices } from "./pass-apple-service.ts";
import { googlePassObject, type PassCtx, readPassCard } from "./pass-build.ts";
import { appleSigner, googleSigner, walletsConfigured } from "./pass-config.ts";
import { updateGoogleObject } from "./pass-google-api.ts";
import { type MembershipRow, readMembership } from "./rewards.ts";

const APNS = "https://api.push.apple.com/3/device/";

type HttpClient = { close(): void };
type MakeClient = (options: Record<string, unknown>) => HttpClient;

/** One empty push a phone. Answers the phones Apple says are gone. */
async function pushApple(fnName: string, signer: AppleSigner, pushTokens: string[]): Promise<string[]> {
  const make = (Deno as unknown as { createHttpClient?: MakeClient }).createHttpClient;
  if (typeof make !== "function") {
    console.error(`[${fnName}]`, JSON.stringify({ code: "apns_unavailable", error: "this runtime has no Deno.createHttpClient; passes update when pulled down in Wallet" }));
    return [];
  }
  // Deno 2 names them cert and key; Deno 1 named them certChain and privateKey.
  const client = make({ cert: signer.certPem, key: signer.keyPem, certChain: signer.certPem, privateKey: signer.keyPem });
  const gone: string[] = [];
  try {
    for (const token of pushTokens) {
      const res = await fetch(`${APNS}${token}`, { method: "POST", headers: { "apns-topic": signer.passTypeId }, body: "{}", client, signal: AbortSignal.timeout(8_000) } as RequestInit);
      await res.body?.cancel();
      if (res.status === 410) gone.push(token);
      else if (!res.ok) console.error(`[${fnName}]`, JSON.stringify({ code: "apns_refused", status: res.status }));
    }
  } finally {
    client.close();
  }
  return gone;
}

async function tellApple(ctx: PassCtx, m: MembershipRow, secret: string): Promise<void> {
  const devices = await readPassDevices(ctx.admin, { membershipId: m.id });
  if (devices.length === 0) return;
  const signer = await appleSigner(ctx.fnName);
  if (signer instanceof Response) return;
  // Draw the new count's picture before the phone comes for its pass.
  const read = await readPassCard(ctx.admin, m, secret);
  if (read) await cardPictureWhenReady(pictureDeps(ctx.fnName, ctx.env, ctx.admin), { ...read.picture, layout: "apple" });
  const gone = new Set(await pushApple(ctx.fnName, signer, devices.map((d) => d.pushToken)));
  for (const d of devices.filter((x) => gone.has(x.pushToken))) {
    const { error } = await ctx.admin.rpc("reward_pass_device_unregister", { p_device_id: d.deviceId, p_membership_id: m.id });
    if (error) throw new Error(`reward_pass_device_unregister: ${error.message}`);
  }
}

async function tellGoogle(ctx: PassCtx, m: MembershipRow, secret: string): Promise<void> {
  const signer = await googleSigner(ctx.fnName);
  if (signer instanceof Response) return;
  const read = await readPassCard(ctx.admin, m, secret);
  if (read) await updateGoogleObject(signer, await googlePassObject(ctx, signer, read));
}

async function tell(ctx: PassCtx, card: { id: string } | { placeId: string; consumerId: string }): Promise<void> {
  const wallets = walletsConfigured();
  const secret = cardCodeSecret();
  if (!secret || (!wallets.apple && !wallets.google)) return;
  const m = await readMembership(ctx.admin, card);
  if (!m) return;
  const said = await Promise.allSettled([wallets.apple ? tellApple(ctx, m, secret) : null, wallets.google ? tellGoogle(ctx, m, secret) : null]);
  said.forEach((r, i) => {
    if (r.status === "rejected") console.error(`[${ctx.fnName}]`, JSON.stringify({ code: "pass_update_failed", wallet: i === 0 ? "apple" : "google", error: r.reason instanceof Error ? r.reason.message : String(r.reason) }));
  });
}

/** This card changed: its wallet passes follow, after the answer has gone. */
export function passChanged(ctx: PassCtx, card: { id: string } | { placeId: string; consumerId: string }): void {
  runInBackground(tell(ctx, card));
}
