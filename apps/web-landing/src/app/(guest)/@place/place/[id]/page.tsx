import { RightColumnIdle } from "@/components/guest/RightColumn";

// A pasted /place/<id> draws its place in the page itself, as the centred
// modal over Home (MESITA-6563): this slot draws nothing.
export default function PlaceSlotDirect() {
  return <RightColumnIdle />;
}
