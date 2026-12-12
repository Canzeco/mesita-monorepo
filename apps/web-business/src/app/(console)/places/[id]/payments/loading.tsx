import { PlacePageLoading } from "@/components/place-manage/PlacePageLoading";

// Payments while business-payments-get answers (MESITA-3600): Switches, then Accounts.
export default function PaymentsLoading() {
  return <PlacePageLoading label="Payments" cards={[4, 3]} />;
}
