import { InstagramPage } from "@/components/consumer/me/InstagramModal";

// /me/instagram — the guest's Instagram: the handle, Verified or Not
// verified, and the Verify button (MESITA-5296; no VIP).
export const dynamic = "force-dynamic";

export default function Page() {
  return <InstagramPage />;
}
