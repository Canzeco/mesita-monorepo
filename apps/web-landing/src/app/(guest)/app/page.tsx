import { titledMetadata } from "@/lib/request-language";
import { AppDownload } from "@/components/guest/AppDownload";

// /app (MESITA-6431, MESITA-6435): the download page Sign in opens and the QR
// points at. A sibling of app/app/return/route.ts (/app/return, the phone's
// way back from Stripe), which it never touches.

// The title in the request's language (MESITA-6456).
export const generateMetadata = titledMetadata("getApp", {
  alternates: { canonical: "/app" },
});

export default function AppPage() {
  return <AppDownload />;
}
