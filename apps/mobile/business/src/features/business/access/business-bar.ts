import { useRouter, type Href } from "expo-router";

import type { SubPages } from "../components/sub-page-bar";
import { commerceHref, placeHref, rewardsHref, settingsHref, TAB_META, tabOn, type RewardsView } from "./menu";
import { useBusinessIdentity, useCapabilities, useFramePlace } from "./queries";
import type { BusinessT } from "./words";

/** Business's sub-pages (the web's place-sub-pages, MESITA-8037): Payments'
 *  Account, Premier, and Settings' Team and Place. What the place sells
 *  (`manage`) is the menu's Prepaid (MESITA-8091). */
type BusinessKey = "setup" | "premier" | "team" | "place";

function hrefOf(placeId: string, key: BusinessKey): string {
  if (key === "setup") return commerceHref(placeId, key);
  return key === "premier" ? placeHref(placeId, "premier") : settingsHref(placeId, key);
}

/** The one bar Payments' Account, Premier and Settings wear (Pato, 2026-12-26,
 *  MESITA-8037): Account · Premier · Team · Place, each only while its
 *  capability is on, Place its owner's alone. */
export function useBusinessBar(placeId: string, value: BusinessKey, t: BusinessT): SubPages<BusinessKey> {
  const router = useRouter();
  const capabilities = useCapabilities(placeId);
  const owner = useFramePlace(placeId).data?.seat === "owner";
  const items: SubPages<BusinessKey>["items"] = [
    ...(tabOn("payments", capabilities) ? [{ key: "setup" as const, label: t("common.label.account"), line: t("tabs.line.account") }] : []),
    ...(tabOn("premier", capabilities) ? [{ key: "premier" as const, label: TAB_META.premier.label, line: t("tabs.premier") }] : []),
    { key: "team" as const, label: t("tabs.label.team"), line: t(owner ? "tabs.line.team" : "tabs.settingsTeam") },
    ...(owner ? [{ key: "place" as const, label: t("common.label.place"), line: t("tabs.line.place") }] : []),
  ];
  return { label: TAB_META.payments.label, items, value, onPick: (key) => router.replace(hrefOf(placeId, key) as Href) };
}

/** The one bar Loyalty's pages wear while the Rewards capability is on
 *  (the web's place-sub-pages): Preview · Stamps · QR, and Notifications with
 *  its flag. */
export function useLoyaltyBar(placeId: string, value: RewardsView, t: BusinessT): SubPages<RewardsView> {
  const router = useRouter();
  const notices = useBusinessIdentity().data?.flags.place_notices === true;
  const items: SubPages<RewardsView>["items"] = [
    { key: "preview" as const, label: t("tabs.label.rewardsPreview"), line: t("tabs.line.rewardsPreview") },
    { key: "card" as const, label: t("tabs.label.rewardsCard"), line: t("tabs.line.rewardsCard") },
    // MESITA-8067: behind the flag `place_notices`.
    ...(notices || value === "notifications" ? [{ key: "notifications" as const, label: t("tabs.label.rewardsNotices"), line: t("tabs.line.rewardsNotices") }] : []),
    { key: "qr" as const, label: t("tabs.label.rewardsQr"), line: t("tabs.line.rewardsQr") },
  ];
  return { label: TAB_META.rewards.label, items, value, onPick: (key) => router.replace(rewardsHref(placeId, key) as Href) };
}
