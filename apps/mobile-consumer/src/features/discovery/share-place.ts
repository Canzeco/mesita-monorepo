import { Share } from "react-native";

import { useGate } from "@/features/auth";

import { shareUrl, type CatalogPlace } from "./model";
import { useRecordShare, useShareCode } from "./queries";

/** A card's Share, one way on Home, Search and Me › Saved (MESITA-5985): the
 *  system sheet with the name and the link; a member's finished share is
 *  recorded. A dismissed or failed sheet does nothing. */
export function useSharePlace(): (place: CatalogPlace) => Promise<void> {
  const member = useGate().member;
  const recordShare = useRecordShare();
  const shareCode = useShareCode();
  return async (place) => {
    const done = await Share.share({ message: `${place.name}\n${shareUrl(place, shareCode)}` }).catch(() => null);
    if (member && done?.action === Share.sharedAction) recordShare.mutate(place.id);
  };
}
