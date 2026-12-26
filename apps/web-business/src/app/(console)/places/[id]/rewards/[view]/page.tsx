import { notFound } from "next/navigation";
import { QrSheet } from "@/components/rewards/QrSheet";
import { CardPreview, RewardsCard } from "@/components/rewards/RewardsCard";
import { LoadFailed } from "@/components/shell/Page";
import { getConsoleLanguage, getServerT } from "@/i18n/server";
import { word } from "@/i18n/word";
import { getRewards, getRewardSheet, listRewardMembers } from "@/lib/api/rewards";
import { requireTab } from "@/lib/identity";
import { getManagePlace } from "@/lib/place-view";
import { rewardsError } from "@/lib/rewards";
import { REWARDS_VIEWS, rewardsHref } from "@/lib/routes";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("tabs.label.loyalty"); } };

// Loyalty (Rewards until MESITA-8034; MESITA-7708): the guests' visits card.
// Three sub-pages here, and Vouchers, which is Payments' page (MESITA-8038):
//   preview  the saved card as a guest sees it.
//   card   Stamps: the switch, the numbers, the settings and the members; before the
//          first save, one panel that turns it on.
//   qr     the sheet the place prints.
// There while Mesita's Rewards switch is on, or at a test place; a 404
// anywhere else. Everyone on the team sees it; a viewer changes nothing, and
// the server refuses them too.
export default async function Page({ params }: { params: Promise<{ id: string; view: string }> }) {
  const { id, view } = await params;
  await requireTab("rewards", id);
  const known = REWARDS_VIEWS.find((v) => v === view);
  if (!known) notFound();

  if (known === "qr") {
    const { language } = await getConsoleLanguage();
    const sheetLanguage = language === "es-MX" ? "es" : "en";
    const [rewards, sheet, t] = await Promise.all([getRewards(id), getRewardSheet(id, sheetLanguage), getServerT()]);
    if (!rewards.ok) return <LoadFailed title={t("rewards.sheetError")} message={rewardsError(t, rewards.code)} retryHref={rewardsHref(id, "qr")} />;
    return <QrSheet placeId={id} name={rewards.data.place.name} settings={rewards.data.settings} first={sheet} language={sheetLanguage} />;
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
