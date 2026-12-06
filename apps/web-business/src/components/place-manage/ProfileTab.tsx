"use client";

// Profile — the place's profile editor: PlaceSection (basics · photos ·
// location · hours · channels), saved through business-place-update.
// Photos is the gallery editor (MESITA-3504).

import { PlaceSection } from "@/components/place-manage/sections/PlaceSection";
import { usePlaceContext } from "@/components/place-manage/PlaceContext";

export function ProfileTab({ staff = false }: { staff?: boolean } = {}) {
  const { place } = usePlaceContext();
  return <PlaceSection place={place} staff={staff} />;
}
