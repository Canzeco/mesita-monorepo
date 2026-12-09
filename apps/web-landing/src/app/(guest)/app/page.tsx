import type { Metadata } from "next";
import { AppDownload } from "@/components/guest/AppDownload";

// /app (MESITA-6431, MESITA-6435): the download page Sign in opens and the QR
// points at. A sibling of app/app/return/route.ts (/app/return, the phone's
// way back from Stripe), which it never touches.

export const metadata: Metadata = {
  title: "Get the app",
  alternates: { canonical: "/app" },
};

export default function AppPage() {
  return <AppDownload />;
}
