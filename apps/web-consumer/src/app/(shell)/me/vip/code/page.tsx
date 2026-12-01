import { redirect } from "next/navigation";
import { CONSUMER_ROUTES } from "@/lib/consumer-route-contract";

// HIDDEN (Pato, 2026-11-30, MESITA-5296: "THERE IS NO VIP YET … VIP MIGHT
// COME IN FUTURE EDITIONS BUT NOT NOW"). Class, the invitation code and Bring
// your people stay parked in components/consumer/me/VipModal.tsx; the
// address lands on Me. The codes, tables and EFs are untouched.
export default function Page() {
  redirect(CONSUMER_ROUTES.me);
}
