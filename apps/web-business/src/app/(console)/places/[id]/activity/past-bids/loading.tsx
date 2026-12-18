import { MonitorLoading } from "@/components/place-manage/MonitorLoading";
import { word } from "@/i18n/word";

// Activity › Bids' bones (MESITA-6781): the Monitor skeleton.
export default function Loading() {
  return <MonitorLoading label={word("bids.label.bids")} />;
}
