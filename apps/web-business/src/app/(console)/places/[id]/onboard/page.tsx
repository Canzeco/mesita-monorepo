import { redirect } from "next/navigation";
import { onboardGateHref } from "@/lib/routes";

export const dynamic = "force-dynamic";

// Onboard is no page of its own since MESITA-6353 (Pato 2026-12-08: Payments
// shows one of two views): its steps are Payments' first view, shown until
// the place is onboarded. This address stays for old links and for a Stripe
// setup opened before the change, whose `?stripe=` mark travels along.
export default async function OnboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ stripe?: string }>;
}) {
  const [{ id }, { stripe }] = await Promise.all([params, searchParams]);
  redirect(onboardGateHref(id, "payments", stripe));
}
