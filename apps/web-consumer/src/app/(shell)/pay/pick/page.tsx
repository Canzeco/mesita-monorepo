import { redirect } from "next/navigation";
import { CONSUMER_ROUTES } from "@/lib/consumer-route-contract";

// /pay/pick: an old address. Pay Bill is the QR page since MESITA-5194.
export default function Page() {
  redirect(CONSUMER_ROUTES.payCode);
}
