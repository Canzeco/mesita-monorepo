import { PhonePage } from "@/components/consumer/me/PhonePage";

// /me/phone — the guest's phone: add, verify by SMS, change, remove
// (MESITA-5346; under Profile's Save before).
export const dynamic = "force-dynamic";

export default function Page() {
  return <PhonePage />;
}
