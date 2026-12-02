import { PayPage } from "@/components/consumer/pay/PayPage";

// The old query shapes (?payment=, ?tab=, ?place=) are rows in
// legacy-redirects.ts; this page only renders Pay.
export default function Page() {
  return <PayPage />;
}
