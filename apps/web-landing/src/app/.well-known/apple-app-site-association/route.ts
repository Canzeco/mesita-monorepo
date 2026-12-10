import { appleAppSiteAssociation, associationResponse } from "@/lib/app-association";

// /.well-known/apple-app-site-association (MESITA-6557): which mesita.ai
// addresses open the iPhone app. 404 while APPLE_TEAM_ID is unset
// (lib/app-association.ts). Read per request, so it never ships baked into a
// build; Vercel still binds env vars to a deployment.
export const dynamic = "force-dynamic";

export function GET(): Response {
  return associationResponse(appleAppSiteAssociation(process.env.APPLE_TEAM_ID));
}
