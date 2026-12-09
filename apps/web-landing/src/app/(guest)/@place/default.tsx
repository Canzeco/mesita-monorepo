import { RightColumnIdle } from "@/components/guest/RightColumn";

// Nothing selected (MESITA-6437): the idle marker, so the shell drops the
// right column and the page takes its width (MESITA-6480).
export default function PlaceSlotDefault() {
  return <RightColumnIdle />;
}
