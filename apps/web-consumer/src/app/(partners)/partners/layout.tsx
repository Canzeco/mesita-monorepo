import type { Metadata } from "next";
import { MobileFrame } from "@/components/consumer/MobileFrame";

// THE PARTNERS SITE (MESITA-5772, Genesis I4: "A new subdomain:
// partners.mesita.ai, with a very simple console"). The proxy rewrites every
// address on partners.mesita.ai into this folder and answers 404 for it on
// every other host (lib/supabase/middleware.ts partnersHostRoute), so the
// browser shows `/` and these pages are never part of mesita.ai. Outside the
// (shell): no bar, no edge wall; the page reads the session itself, and the
// partner Edge Functions are the wall. Same phone card as sign-in.
export const metadata: Metadata = {
  title: "Partners",
  description: "Bring new restaurants to Mesita and earn 30%.",
  robots: { index: false },
};

export default function PartnersLayout({ children }: { children: React.ReactNode }) {
  return <MobileFrame>{children}</MobileFrame>;
}
