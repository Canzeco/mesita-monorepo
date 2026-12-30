import { notFound } from "next/navigation";
import { QrSheet } from "@/components/rewards/QrSheet";
import { NoticesCard } from "@/components/rewards/NoticesCard";
import { CardPreview, RewardsCard } from "@/components/rewards/RewardsCard";
import { LoadFailed } from "@/components/shell/Page";
import { getConsoleLanguage, getServerT } from "@/i18n/server";
import { word } from "@/i18n/word";
import { listNotices } from "@/lib/api/notices";
import { getRewards, getRewardSheet, listRewardMembers } from "@/lib/api/rewards";
import { flagOn } from "@/lib/identity";
import { getManagePlace } from "@/lib/place-view";
import { rewardsError } from "@/lib/rewards";
import { REWARDS_ON, REWARDS_VIEWS, rewardsHref } from "@/lib/routes";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("tabs.label.loyalty"); } };

// Loyalty (Rewards until MESITA-8034; MESITA-7708): the guests' visits card.
// Its sub-pages (Vouchers left for the menu's Prepaid, MESITA-8091):
//   preview  the saved card as a guest sees it.
//   card   Stamps: the switch, the numbers, the settings and the members; before the
//          first save, one panel that turns it on.
//   notifications  one line to the guests who hold the card, and what was
//          sent (MESITA-8067); behind the flag `place_notices`, a 404 while off.
//   qr     the sheet the place prints.
// Rewards is off for good (MESITA-8177): every address here is a 404 and the
// menu has no row; MESITA-8169 deletes these pages. Everyone on the team sees
// it; a viewer changes nothing, and the server refuses them too.
export default async function Page({ params }: { params: Promise<{ id: string; view: string }> }) {
  const { id, view } = await params;
  if (!REWARDS_ON) notFound();
  const known = REWARDS_VIEWS.find((v) => v === view);
  if (!known) notFound();

  if (known === "qr") {
    const { language } = await getConsoleLanguage();
    const sheetLanguage = language === "es-MX" ? "es" : "en";
    const [rewards, sheet, t] = await Promise.all([getRewards(id), getRewardSheet(id, sheetLanguage), getServerT()]);
    if (!rewards.ok) return <LoadFailed title={t("rewards.sheetError")} message={rewardsError(t, rewards.code)} retryHref={rewardsHref(id, "qr")} />;
    return <QrSheet placeId={id} name={rewards.data.place.name} settings={rewards.data.settings} first={sheet} language={sheetLanguage} />;
  }

  if (known === "notifications") {
    if (!(await flagOn("place_notices"))) notFound();
    const [rewards, sent, manage, t] = await Promise.all([getRewards(id), listNotices(id), getManagePlace(id), getServerT()]);
    if (!rewards.ok) return <LoadFailed title={t("rewards.loadError")} message={rewardsError(t, rewards.code)} retryHref={rewardsHref(id, "notifications")} />;
    return <NoticesCard placeId={id} holders={rewards.data.stats.members} first={sent} canEdit={manage?.role !== "viewer"} />;
  }

  if (known === "preview") {
    const [rewards, t] = await Promise.all([getRewards(id), getServerT()]);
    if (!rewards.ok) return <LoadFailed title={t("rewards.loadError")} message={rewardsError(t, rewards.code)} retryHref={rewardsHref(id, "preview")} />;
    return <CardPreview placeId={id} rewards={rewards.data} />;
  }

  const [rewards, members, manage, t] = await Promise.all([getRewards(id), listRewardMembers(id), getManagePlace(id), getServerT()]);
  if (!rewards.ok) return <LoadFailed title={t("rewards.loadError")} message={rewardsError(t, rewards.code)} retryHref={rewardsHref(id, "card")} />;
  return <RewardsCard placeId={id} rewards={rewards.data} members={members} canEdit={manage?.role !== "viewer"} />;
}
