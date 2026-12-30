import { Share } from "react-native";

import { useGate } from "@/features/auth";
import { useT } from "@/lib/i18n/useT";

import { shareUrl, type CatalogPlace } from "./model";
import { useRecordShare, useShareCode } from "./queries";

/** A card's Share, one way on Home, Me › Saved, a person's page and the
 *  place screen (MESITA-5985), never on Search: the system sheet with the
 *  name and the link (the slug when it has one, and the guest's `?s=` share
 *  code); a member's finished share is recorded (consumer-place-share-track).
 *  A dismissed or failed sheet does nothing. */
export function useSharePlace(): (place: Pick<CatalogPlace, "id" | "slug" | "name">) => Promise<void> {
  const member = useGate().member;
  const recordShare = useRecordShare();
  const shareCode = useShareCode();
  return async (place) => {
    const done = await Share.share({ message: `${place.name}\n${shareUrl(place, shareCode)}` }).catch(() => null);
    if (member && done?.action === Share.sharedAction) recordShare.mutate(place.id);
  };
}

/** Me › Settings' Share Mesita: the system sheet with one line and mesita.ai. */
export function useShareMesita(): () => Promise<void> {
  const t = useT();
  return async () => {
    await Share.share({ title: "Mesita", message: `${t("me.share.message")} https://mesita.ai/` }).catch(() => null);
  };
}
