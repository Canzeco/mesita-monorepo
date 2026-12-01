// /pay/pick redirects to the QR (MESITA-5317), so it waits in the QR's frame.
import { PayCodeLoading } from "@/components/consumer/pay/PayCodeScreen";

export default function Loading() {
  return <PayCodeLoading />;
}
