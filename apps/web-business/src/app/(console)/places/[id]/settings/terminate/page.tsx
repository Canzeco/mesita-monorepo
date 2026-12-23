import { notFound, redirect } from "next/navigation";
import { LoadFailed } from "@/components/shell/Page";
import { getServerT } from "@/i18n/server";
import { word } from "@/i18n/word";
import { getPlacePayments } from "@/lib/api/payments";
import { requireTab } from "@/lib/identity";
import { getManagePlace } from "@/lib/place-view";
import { commerceHref, terminateHref } from "@/lib/routes";
import { TerminateView } from "./TerminateView";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("profile.label.settings"); } };

/** Ending the Commerce account, the page Settings › Place's Terminate row
 *  opens (Pato, 2026-12-23, MESITA-7751: "terminate account to settings, not
 *  in payments"). The owner's alone, and gone while Payments is off. Once the
 *  account ended, its one page is Payments, where the place pays what it owes. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await Promise.all([requireTab("settings"), requireTab("payments")]);
  const manage = await getManagePlace(id);
  if (manage?.seat !== "owner") notFound();
  const [t, payments] = await Promise.all([getServerT(), getPlacePayments(id)]);
  if (!payments.ok) return <LoadFailed title={t("offers.loadError")} message={payments.error} retryHref={terminateHref(id)} />;
  if (payments.data.commerce && payments.data.commerce.status !== "open") redirect(commerceHref(id, "setup"));
  return <TerminateView placeId={id} payments={payments.data} />;
}
