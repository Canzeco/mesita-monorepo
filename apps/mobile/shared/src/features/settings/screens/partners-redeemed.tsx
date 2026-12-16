import { View } from "react-native";

import { EmptyState } from "@/components/empty-state";
import { useT } from "@/lib/i18n/useT";

import { TicketList, TicketListWait } from "../components/ticket-list";
import type { PartnerPurchase, PartnerPurchases, PartnerStanding } from "../partners";
import { referralRows } from "../referral-ticket";

import { FailedLine, parts, shareCode } from "./partners-parts";
import type { ListRead } from "./partners-payouts";

// REFERRALS › REDEEMED (Pato, MESITA-7142): one Referral ticket for each
// purchase that used the guest's code, in the rows Tickets draws. Empty, it
// offers the one thing that fills it.

export function RedeemedTab({
  standing,
  purchases,
  onReload,
  onSetup,
  onOpen,
}: {
  standing: PartnerStanding;
  purchases: ListRead<PartnerPurchases>;
  onReload: () => void;
  onSetup: () => void;
  onOpen: (id: string) => void;
}) {
  const t = useT();
  const read = purchases.data;
  if (!read && !purchases.failed) return <TicketListWait />;
  if (!read) {
    return (
      <View style={parts.content}>
        <FailedLine text={t("mePartners.loadFailed")} onRetry={onReload} />
      </View>
    );
  }
  const rows = read.kind === "ready" ? referralRows(t, read.data.purchases, standing.payoutsOpen) : [];
  if (rows.length === 0) {
    const code = standing.code?.status === "active" ? standing.code : null;
    if (standing.deactivated) return <EmptyState icon="ticket" title={t("mePartners.emptyLeft")} />;
    return code ? (
      <EmptyState
        icon="ticket"
        title={t("mePartners.redeemedEmpty")}
        message={t("mePartners.redeemedEmptyLine")}
        action={{ label: t("mePartners.shareCode"), onPress: () => shareCode(t, code) }}
      />
    ) : (
      <EmptyState
        icon="ticket"
        title={t("mePartners.redeemedNone")}
        message={t("mePartners.redeemedNoneLine")}
        action={{ label: t("mePartners.setupCta"), onPress: onSetup }}
      />
    );
  }
  return <TicketList rows={rows} groups={{ open: t("mePartners.under"), over: t("mePartners.reached") }} onOpen={(row) => onOpen((row.from as PartnerPurchase).id)} />;
}
