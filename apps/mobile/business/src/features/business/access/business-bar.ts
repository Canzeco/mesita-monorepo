import { useRouter, type Href } from "expo-router";

import type { SubPages } from "../components/sub-page-bar";
import { commerceHref, placeHref, settingsHref, TAB_META, tabOn } from "./menu";
import { useCapabilities, useFramePlace } from "./queries";
import type { BusinessT } from "./words";

/** Business's sub-pages (the web's place-sub-pages, MESITA-8037): Payments'
 *  two, Premier, and Settings' Team and Place. */
export type BusinessKey = "setup" | "manage" | "premier" | "team" | "place";

function hrefOf(placeId: string, key: BusinessKey): string {
  if (key === "setup" || key === "manage") return commerceHref(placeId, key);
  return key === "premier" ? placeHref(placeId, "premier") : settingsHref(placeId, key);
}

/** The one bar Payments, Premier and Settings wear (Pato, 2026-12-26,
 *  MESITA-8037): Account · Payments · Premier · Team · Place, each only while
 *  its capability is on, Place its owner's alone. `locked` puts the padlock on
 *  Payments until the place is activated; `ended` drops it, since an ended
 *  account sells nothing. */
export function useBusinessBar(placeId: string, value: BusinessKey, t: BusinessT, opts: { locked?: boolean; ended?: boolean } = {}): SubPages<BusinessKey> {
  const router = useRouter();
  const capabilities = useCapabilities(placeId);
  const owner = useFramePlace(placeId).data?.seat === "owner";
  const items: SubPages<BusinessKey>["items"] = [
    ...(tabOn("payments", capabilities)
      ? [
          { key: "setup" as const, label: t("common.label.account"), line: t("tabs.line.account") },
          ...(opts.ended ? [] : [{ key: "manage" as const, label: t("commerce.label.payments"), locked: opts.locked, line: t("tabs.line.sell") }]),
        ]
      : []),
    ...(tabOn("premier", capabilities) ? [{ key: "premier" as const, label: TAB_META.premier.label, line: t("tabs.premier") }] : []),
    { key: "team" as const, label: t("tabs.label.team"), line: t(owner ? "tabs.line.team" : "tabs.settingsTeam") },
    ...(owner ? [{ key: "place" as const, label: t("common.label.place"), line: t("tabs.line.place") }] : []),
  ];
  return { label: TAB_META.payments.label, items, value, onPick: (key) => router.replace(hrefOf(placeId, key) as Href) };
}
