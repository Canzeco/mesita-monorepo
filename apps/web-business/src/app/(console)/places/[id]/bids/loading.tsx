import { MonitorLoading } from "@/components/place-manage/MonitorLoading";
import { word } from "@/i18n/word";

// Bids' bones (MESITA-6544): the Monitor skeleton.
export default function Loading() {
  return <MonitorLoading label={word("bids.label.bids")} />;
}
