import { PlacePageLoading } from "@/components/place-manage/PlacePageLoading";
import { word } from "@/i18n/word";

// Rewards while its two reads answer: the card, then the members.
export default function RewardsLoading() {
  return <PlacePageLoading label={word("tabs.label.rewards")} cards={[2, 4]} />;
}
