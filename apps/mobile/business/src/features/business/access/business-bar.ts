import { useRouter, type Href } from "expo-router";

import type { SubPages } from "../components/sub-page-bar";
import { commerceHref, placeHref, settingsHref, TAB_META } from "./menu";
import { useFramePlace } from "./queries";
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
 *  MESITA-8037): Account · Premier · Team · Place, Place its owner's alone. */
export function useBusinessBar(placeId: string, value: BusinessKey, t: BusinessT): SubPages<BusinessKey> {
  const router = useRouter();
  const owner = useFramePlace(placeId).data?.seat === "owner";
  const items: SubPages<BusinessKey>["items"] = [
    { key: "setup" as const, label: t("common.label.account"), line: t("tabs.line.account") },
    { key: "premier" as const, label: TAB_META.premier.label, line: t("tabs.premier") },
    { key: "team" as const, label: t("tabs.label.team"), line: t(owner ? "tabs.line.team" : "tabs.settingsTeam") },
    ...(owner ? [{ key: "place" as const, label: t("common.label.place"), line: t("tabs.line.place") }] : []),
  ];
  return { label: TAB_META.payments.label, items, value, onPick: (key) => router.replace(hrefOf(placeId, key) as Href) };
}
