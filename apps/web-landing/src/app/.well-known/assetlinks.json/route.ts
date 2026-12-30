import { assetLinks, associationResponse } from "@/lib/app-association";

// /.well-known/assetlinks.json (MESITA-6557): which app may open mesita.ai
// links on Android. 404 while ANDROID_CERT_SHA256 (Mesita) and
// ANDROID_WALLET_CERT_SHA256 (Mesita Wallet) are both unset
// (lib/app-association.ts). Read per request, as its Apple twin.
export const dynamic = "force-dynamic";

export function GET(): Response {
  return associationResponse(assetLinks(process.env.ANDROID_CERT_SHA256, process.env.ANDROID_WALLET_CERT_SHA256));
}
