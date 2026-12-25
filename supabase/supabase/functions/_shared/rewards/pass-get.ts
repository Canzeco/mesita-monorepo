// consumer-reward-pass-get: the guest puts their card in a wallet
// (MESITA-7706).
//
// The order: the body, the wallet's secrets (503 not_configured), the card's
// key (503 not_ready), the guest's card (404 no_card), a card that shows its
// QR (409 no_pass), then the pass. Nothing is written here for Apple. For
// Google the card is written to Google, which is where it lives from then on.

import { json } from "../core/http.ts";
import { isUuid } from "../places/place-id.ts";
import { requireCardSecret } from "./gate.ts";
import { PKPASS_TYPE } from "./pass-apple-service.ts";
import { applePass, googleSaveUrl, type PassCtx, readPassCard } from "./pass-build.ts";
import { appleSigner, googleSigner, isWallet } from "./pass-config.ts";
import { readMembership } from "./rewards.ts";

export async function guestPass(ctx: PassCtx, guestId: string, body: Record<string, unknown>): Promise<Response> {
  const placeId = body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  if (!isWallet(body.wallet)) return json({ ok: false, error: "wallet must be apple or google" }, 400);
  const signer = body.wallet === "apple" ? await appleSigner(ctx.fnName) : await googleSigner(ctx.fnName);
  if (signer instanceof Response) return signer;
  const secret = requireCardSecret(ctx.fnName);
  if (secret instanceof Response) return secret;

  const m = await readMembership(ctx.admin, { placeId, consumerId: guestId });
  const read = m && await readPassCard(ctx.admin, m, secret);
  if (!m || !read) return json({ ok: false, code: "no_card", error: "You don't have this card." }, 404);
  if (!read.card.url) return json({ ok: false, code: "no_pass", error: "This card can't go in a wallet right now." }, 409);
  console.log(`[${ctx.fnName}]`, JSON.stringify({ wallet: body.wallet, place_id: placeId }));

  if ("passTypeId" in signer) {
    const { pkpass } = await applePass(ctx, signer, secret, m, read);
    return new Response(pkpass, { status: 200, headers: { "Content-Type": PKPASS_TYPE, "Content-Disposition": 'attachment; filename="mesita-card.pkpass"', "Cache-Control": "no-store" } });
  }
  return json({ ok: true, url: await googleSaveUrl(ctx, signer, read) });
}
