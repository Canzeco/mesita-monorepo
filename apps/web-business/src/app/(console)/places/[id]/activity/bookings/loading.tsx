import { MonitorLoading } from "@/components/place-manage/MonitorLoading";
import { word } from "@/i18n/word";

export default function Loading() {
  return <MonitorLoading label={word("general.label.reservations")} />;
}
