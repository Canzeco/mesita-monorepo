import { PlacePageLoading } from "@/components/place-manage/PlacePageLoading";
import { word } from "@/i18n/word";

// Payments while business-payments-get answers (MESITA-3600): Switches, then Accounts.
export default function PaymentsLoading() {
  return <PlacePageLoading label={word("common.label.commerce")} cards={[4, 3]} />;
}
