import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";

import { Happened, type TicketEvent } from "@/components/happened";
import { Text } from "@/components/text";
import { TicketCard, type TicketFact } from "@/components/ticket-card";
import { TicketPage } from "@/components/ticket-page";
import { moneyLabel } from "@/generated/shared/lib/money";
import { clock, day } from "@/lib/clock";
import { useT } from "@/lib/i18n/useT";

import { TicketFailed, TicketGone, TicketLoading, TicketNumber } from "../components/ticket-frame";
import { displayPartnerCode, listPartnerPurchases, PARTNER_PURCHASES_KEY, usePartnerStanding, type PartnerPurchase } from "../partners";
import { boughtWords, referralLine, referralProgress, referralStatus } from "../referral-ticket";

/** THE REFERRAL TICKET (Pato, MESITA-7142): one for each purchase a place paid
 *  with the guest's code, from that checkout to the payout in their bank. It
 *  is read from the list Referrals › Redeemed shows, and asks nothing of the
 *  guest: staff send the payout. */
function Body({ purchase: p, payoutsOpen, testMode, onBack }: { purchase: PartnerPurchase; payoutsOpen: boolean; testMode: boolean; onBack: () => void }) {
  const t = useT();
  const money = (cents: number) => moneyLabel(cents, p.currency.toUpperCase());
  const at = (iso: string | null | undefined) => {
    const d = iso ? new Date(iso) : null;
    return d && !Number.isNaN(d.getTime()) ? `${day(d)}, ${clock(d)}` : null;
  };
  const facts: TicketFact[] = [
    { label: t("mePartners.factBought"), value: boughtWords(t, p) },
    { label: t("mePartners.factPaid"), value: money(p.amount_paid_cents) },
    ...(p.code ? [{ label: t("mePartners.factCode"), value: displayPartnerCode(p.code) }] : []),
    ...(p.taken_back_cents > 0 ? [{ label: t("mePartners.factTakenBack"), value: money(p.taken_back_cents) }] : []),
    { label: t("mePartners.factYours"), value: money(p.commission_cents), strong: true },
  ];
  const events: TicketEvent[] = [
    { what: t("mePartners.eventPaid"), when: at(p.created_at) },
    ...(p.state === "void" ? [{ what: t("mePartners.eventVoid"), state: "bad" as const }] : []),
    ...(p.state === "on_hold" ? [{ what: t("mePartners.eventHold"), state: "bad" as const }] : []),
    ...(p.state === "on_its_way" ? [{ what: t("mePartners.eventSent") }] : []),
    ...(p.state === "paid" ? [{ what: t("mePartners.eventArrived"), when: at(p.paid_at) }] : [{ what: t("mePartners.eventNext"), state: "next" as const }]),
  ].filter((event) => !(p.state === "void" && event.state === "next"));
  return (
    <TicketPage title={t("settings.label.referral")} line={p.place_name} progress={referralProgress(t, p.state, payoutsOpen)} onBack={onBack}>
      {testMode ? <Text role="small">{t("mePartners.testMode")}</Text> : null}
      <TicketCard status={referralStatus(t, p.state, payoutsOpen)} big={money(p.commission_cents)} lines={[t(referralLine(p.state, payoutsOpen))]} facts={facts} />
      <Happened title={t("tickets.look.happened")} events={events} />
      <TicketNumber id={p.id} label={t("mePartners.number")} spoken={t("mePartners.copyNumber")} />
    </TicketPage>
  );
}

export function ReferralScreen({ id }: { id: string }) {
  const t = useT();
  const router = useRouter();
  const onBack = () => (router.canGoBack() ? router.back() : router.replace("/me/partners"));
  const standing = usePartnerStanding(true);
  const list = useQuery({ queryKey: PARTNER_PURCHASES_KEY, queryFn: ({ signal }) => listPartnerPurchases(signal) });
  if (list.isPending || standing.isPending) return <TicketLoading title={t("settings.label.referral")} onBack={onBack} />;
  if (!list.data || !standing.data) {
    return <TicketFailed title={t("settings.label.referral")} error={list.error ?? standing.error} onBack={onBack} onRetry={() => void Promise.all([list.refetch(), standing.refetch()])} />;
  }
  const ready = list.data.kind === "ready" ? list.data.data : null;
  const purchase = ready?.purchases.find((p) => p.id === id);
  if (!ready || !purchase) {
    return <TicketGone title={t("settings.label.referral")} icon="megaphone" what={t("mePartners.ticketGone")} action={t("mePartners.backToReferrals")} onBack={onBack} />;
  }
  return <Body purchase={purchase} payoutsOpen={standing.data.on && standing.data.standing.payoutsOpen} testMode={ready.testMode} onBack={onBack} />;
}
