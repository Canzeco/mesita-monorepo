import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";

import { Happened } from "@/components/happened";
import { Text } from "@/components/text";
import { TicketCard } from "@/components/ticket-card";
import { TicketPage } from "@/components/ticket-page";
import { useCapabilities } from "@/features/auth";
import { WALLET_KEY, walletQuery } from "@/features/wallet";
import { useT } from "@/lib/i18n/useT";
import { ticketProgress } from "@/lib/ticket-progress";

import { backToTickets } from "../back-to-tickets";
import { BANK_ACCOUNT_KEY, readBankAccount, type BankAccount } from "../bank-account";
import { BankAccountCard, type BankWords } from "../components/bank-account-card";
import { TicketFailed, TicketGone, TicketLoading } from "../components/ticket-frame";
import { refundTickets, refundView, type Refund } from "../refund";

const WORDS: BankWords = { closed: "tickets.refund.bankClosed", add: "tickets.refund.bankAdd", ready: "tickets.refund.bankReady", check: "mePartners.bankCheckBody" };

/** THE REFUND TICKET (MESITA-7131): the one ticket design, and under it the
 *  bank account Mesita pays, from the first day until the money leaves. */
function RefundView({ refund, account, onCard, onWrite, onReturn, onBack }: {
  refund: Refund;
  /** Undefined until read, or when it could not be. */
  account: BankAccount | undefined;
  onCard: (() => void) | null;
  onWrite: () => void;
  onReturn: () => void;
  onBack: () => void;
}) {
  const t = useT();
  const [now] = useState(() => Date.now());
  const view = refundView(refund, account ? account.open : null, now);
  return (
    <TicketPage title={t("tickets.label.refund")} progress={ticketProgress("refund", refund.state.key)} line={refund.place} onBack={onBack} links={refund.state.key === "problem" || refund.state.key === "not_recovered" ? [{ label: t("tickets.refund.write"), onPress: onWrite }] : []}>
      {refund.testMode ? <Text role="small">{t("tickets.testModeLine")}</Text> : null}
      <TicketCard status={refund.state} big={refund.amount} lines={view.lines} facts={[{ label: t("tickets.refund.card"), value: refund.place, onPress: onCard }]} />
      {view.bank && account ? <BankAccountCard account={account} failed={refund.bounced} here={`/tickets/refund?id=${encodeURIComponent(refund.id)}`} words={WORDS} onReturn={onReturn} /> : null}
      <Happened title={t("tickets.look.happened")} events={view.events} />
    </TicketPage>
  );
}

/** One refund, from the one wallet read. */
export function RefundScreen({ id }: { id: string }) {
  const t = useT();
  // MESITA-7724: Payments off, the credits page does not open.
  const paymentsOn = useCapabilities().payments;
  const router = useRouter();
  const client = useQueryClient();
  const onBack = () => backToTickets(router, "refunds");
  const query = useQuery(walletQuery((read) => {
    const refund = refundTickets(read).find((r) => r.id === id) ?? null;
    return { refund, hasCard: refund !== null && read.balances.some((b) => b.place_id === refund.placeId) };
  }));
  const bank = useQuery({ queryKey: BANK_ACCOUNT_KEY, queryFn: ({ signal }) => readBankAccount(signal), enabled: !!query.data?.refund });
  if (query.isPending) return <TicketLoading title={t("tickets.label.refund")} onBack={onBack} />;
  if (query.isError && !query.data) return <TicketFailed title={t("tickets.label.refund")} error={query.error} onBack={onBack} onRetry={() => void query.refetch()} />;
  const refund = query.data?.refund;
  if (!refund) return <TicketGone title={t("tickets.label.refund")} icon="rotate-ccw" what={t("tickets.refund.gone")} action={t("tickets.backToTickets")} onBack={onBack} />;
  return (
    <RefundView
      refund={refund}
      account={bank.data}
      onCard={paymentsOn && query.data?.hasCard ? () => router.push({ pathname: "/wallet/place/[id]", params: { id: refund.placeId } }) : null}
      onWrite={() => router.push("/me/contact")}
      onReturn={() => {
        void client.invalidateQueries({ queryKey: BANK_ACCOUNT_KEY });
        void client.invalidateQueries({ queryKey: WALLET_KEY });
      }}
      onBack={onBack}
    />
  );
}
