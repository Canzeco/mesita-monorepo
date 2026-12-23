import { useEffect, useState, type ReactNode } from "react";
import { Alert, Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/text";
import { businessColors as colors, radius, space } from "@/theme";

import type { BusinessT } from "../access/words";
import { markDecisionSeen, signContract, withdrawLine, type LoyaltyCardsContract } from "./credit-api";
import { creditLineCase, fullDay, headline, money, type CreditLineCatalog, type CreditLineView } from "./credit";
import { Bar, LinesTable } from "./credit-lines";
import { AccountRow } from "./account-row";
import { attempt } from "./rules";
import { Pill } from "../components/pill";

// THE COMMERCE ACCOUNT AND THE BALANCE LIMIT (web-business payments/AccountsCard,
// AgreementRow, CreditLineRow, CreditLinesTable, CreditDecisionNotice): the
// Accounts card's rows under Stripe. In setup only a step's button and its sheet
// show. A limit is asked for on the web console, which this opens
// (MESITA-7407). A change here refetches the whole page. The decisions are
// ./credit (tested there).

/** The codes whose sentence already says everything; any other names the id. */
const KNOWN = new Set(["not_owner", "not_pending"]);

export type CreditInput = {
  placeId: string;
  canEdit: boolean;
  currency: string;
  /** MESITA-7561: nothing locks the currency yet, so the owner picks it in the terms. */
  currencyOpen: boolean;
  contract: LoyaltyCardsContract;
  limit: { limit_cents: number | null; outstanding_cents: number; fee_bps: number | null } | null;
  lines: CreditLineView[];
  catalog: CreditLineCatalog | null;
};

const CURRENCY_NAME: Record<string, string> = {
  MXN: "Mexican pesos",
  USD: "US dollars",
  CAD: "Canadian dollars",
  EUR: "euros",
  GBP: "pounds sterling",
  BRL: "Brazilian reais",
  COP: "Colombian pesos",
  CLP: "Chilean pesos",
  PEN: "Peruvian soles",
  JPY: "Japanese yen",
};
/** MESITA-7561 (Pato, 2026-12-20): the currencies an owner picks, one per
 *  Stripe Connect country; the server's TERMS_CURRENCIES. The web's twin is
 *  AgreementRow.tsx. */
const PICKABLE = ["MXN", "USD", "CAD"] as const;
const SYMBOL: Record<string, string> = { MXN: "MX$", USD: "US$", CAD: "CA$" };
const SUPPORT = "mailto:support@mesita.ai?subject=Prepaid%20capacity";

/** Signed at an older terms version: a new one to sign. */
const needsResign = (c: LoyaltyCardsContract) => !c.signed && (c.outdated ?? !!c.terms_version);
const hasSignature = (c: LoyaltyCardsContract) => !!c.signed_at && !!c.terms_version;

export function CreditBox({
  input,
  refetch,
  onError,
  t,
  lng,
  setup = null,
  guarantor = null,
}: {
  input: CreditInput;
  /** Reads the page again; false when the read failed. */
  refetch: () => Promise<boolean>;
  onError: (message: string | null) => void;
  t: BusinessT;
  lng: string;
  /** Setup draws the terms' button or the Prepaid capacity row; null draws the
   *  Accounts card's rows. */
  setup?: "account" | "request" | null;
  /** The Guarantor row, between the Commerce account and the balance limit. */
  guarantor?: ReactNode;
}) {
  const { placeId, canEdit, currency, currencyOpen, contract, limit, lines, catalog } = input;
  const choosing = currencyOpen && !contract.signed;
  const [picked, setPicked] = useState<string | null>((PICKABLE as readonly string[]).includes(currency) ? currency : null);
  const [signing, setSigning] = useState(false);
  const [agreeing, setAgreeing] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const live = lines.some((l) => l.state === "live");
  const pending = lines.find((l) => l.state === "pending") ?? null;
  const room = limit?.limit_cents != null && live ? headline(limit.limit_cents, limit.outstanding_cents) : null;
  // In setup nothing is live yet, so there is no limit to have failed to read.
  const rowCase = creditLineCase({ limit: limit ?? (setup ? { limit_cents: null, outstanding_cents: 0, fee_bps: null } : null), lines, catalog, currency, canEdit, agreementSigned: contract.signed, formatDay: (iso) => fullDay(iso, lng), t });
  const resign = needsResign(contract);
  // business.mesita.ai's own page, where the request is sent.
  const request = () => void Linking.openURL(`https://business.mesita.ai/places/${placeId}/payments/setup`);

  async function agree() {
    setSigning(true);
    onError(null);
    const r = await attempt(signContract(placeId, choosing ? picked ?? undefined : undefined));
    setSigning(false);
    setAgreeing(false);
    if (!r.ok) {
      onError(r.error);
      // No answer: the server's read says whether it signed.
      if (!r.code || r.code === "internal") void refetch();
      return;
    }
    void refetch();
  }

  function askWithdraw() {
    if (!pending) return;
    Alert.alert(t("credit.withdrawTitle"), t("credit.withdrawConfirm"), [
      { text: "Keep it", style: "cancel" },
      {
        text: "Withdraw",
        style: "destructive",
        onPress: () => {
          setWithdrawing(true);
          void attempt(withdrawLine(placeId, pending.id)).then(async (r) => {
            setWithdrawing(false);
            // The outcome of a failed withdraw is unknown: show what the server holds first.
            const read = await refetch();
            if (!r.ok) return onError(!r.code || !KNOWN.has(r.code) ? `${r.error} (line ${pending.id.slice(0, 8)})` : r.error);
            if (!read) onError(t("credit.savedReload"));
          });
        },
      },
    ]);
  }

  const value = room ? (room.over ? t("credit.bar.over", { amount: money(room.cents, currency) }) : t("credit.bar.left", { amount: money(room.cents, currency) })) : null;
  const busy = withdrawing;
  const date = contract.signed_at && (contract.signed || resign) ? fullDay(contract.signed_at, lng) : null;

  const agreeSheet = (
    <Sheet open={agreeing} onClose={() => !signing && setAgreeing(false)}>
      <ScrollView contentContainerStyle={styles.sheet} keyboardShouldPersistTaps="handled">
        <Text role="boxTitle" accessibilityRole="header">
          {t("commerce.label.commerceAgreement")}
        </Text>
        {contract.text ? (
          <Text role="small" tone="muted">
            {contract.text}
          </Text>
        ) : (
          <Text role="small" tone="danger">
            {t("credit.agreementLoadFailed")}
          </Text>
        )}
        {choosing ? (
          <View style={styles.pickBox}>
            <Text role="label">{t("credit.currencyPick")}</Text>
            <View style={styles.pickRow} accessibilityRole="radiogroup">
              {PICKABLE.map((c) => {
                const on = picked === c;
                return (
                  <Pressable
                    key={c}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on, disabled: signing }}
                    disabled={signing}
                    onPress={() => setPicked(c)}
                    style={[styles.pick, on ? styles.pickOn : null]}
                  >
                    <Text role="label" tone={on ? "onInk" : "ink"} style={styles.num}>{`${SYMBOL[c]} ${c}`}</Text>
                    <Text role="voucherNote" tone={on ? "onInk" : "muted"}>{CURRENCY_NAME[c]}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Text role="small" tone="muted">{t("credit.currencyLocks")}</Text>
          </View>
        ) : (
          <Text role="label">{t("commerce.label.balanceCurrency", { currency: `${currency} (${CURRENCY_NAME[currency] ?? currency})` })}</Text>
        )}
        {contract.new_owner && limit && limit.outstanding_cents > 0 ? <Text role="label">{t("credit.agreementOwes", { amount: money(limit.outstanding_cents, currency) })}</Text> : null}
        <View style={styles.foot2}>
          <Pill head label={t("common.label.cancel")} disabled={signing} onPress={() => setAgreeing(false)} />
          <Pill head primary label={signing ? t("commerce.label.signing") : t("commerce.label.sign")} disabled={signing || !contract.text || (choosing && !picked)} onPress={() => void agree()} />
        </View>
      </ScrollView>
    </Sheet>
  );
  if (setup === "account") {
    return (
      <>
        <Pill head primary label="Read and sign" disabled={!canEdit || signing} onPress={() => setAgreeing(true)} />
        {agreeSheet}
      </>
    );
  }
  // MESITA-7752: the Prepaid capacity row, Accounts' and setup's third step's.
  const capacityRow = (
    <AccountRow
      label={t("commerce.label.balanceLimit")}
      status={rowCase.state}
      actions={
        rowCase.action === "request" ? (
          <Pill primary label={t("commerce.label.request")} disabled={busy} onPress={request} />
        ) : rowCase.action === "request_more" ? (
          <Pill label={t("credit.bar.requestMore")} disabled={busy} onPress={request} />
        ) : rowCase.action === "withdraw" ? (
          <Pill label={withdrawing ? "Withdrawing…" : "Withdraw"} disabled={busy} onPress={askWithdraw} />
        ) : null
      }
    >
      {value ? (
        <Text role="label" tone={room?.over ? "danger" : "ink"} style={styles.num}>
          {value}
        </Text>
      ) : null}
      <Text role="small" tone="muted">
        {t("credit.bar.sub")}
      </Text>
      {rowCase.line ? (
        <Text role="small" tone="muted">
          {rowCase.line}
        </Text>
      ) : null}
      {rowCase.link && !(setup && rowCase.link.to === "agreement") ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => (rowCase.link?.to === "agreement" ? setAgreeing(true) : void Linking.openURL(SUPPORT))}
        >
          <Text role="small" style={styles.link}>
            {rowCase.link.label}
          </Text>
        </Pressable>
      ) : null}
      {rowCase.reason ? (
        <View style={styles.reason}>
          <Text role="caption" tone="statusRedInk">
            Reason: {rowCase.reason}
          </Text>
        </View>
      ) : null}
      {room && limit?.limit_cents != null ? <Bar lines={lines} limitCents={limit.limit_cents} outstandingCents={limit.outstanding_cents} /> : null}
    </AccountRow>
  );
  if (setup === "request") return capacityRow;

  return (
    <>
      <AccountRow
        label={t("commerce.label.commerceAgreement")}
        status={
          contract.signed
            ? { label: t("commerce.label.signed"), tone: "green" }
            : contract.new_owner
              ? { label: t("commerce.label.newOwner"), tone: "amber" }
              : resign
                ? { label: t("commerce.label.newVersion"), tone: "amber" }
                : { label: t("commerce.label.notSigned"), tone: "grey" }
        }
        actions={
          <>
            {/* MESITA-7661 (Pato 2026-12-22): "Commerce agreement · View agreement". */}
            {hasSignature(contract) ? <Pill label={t("commerce.label.viewAgreement")} onPress={() => setViewing(true)} /> : null}
            {contract.signed ? null : <Pill label={t("commerce.label.sign")} primary disabled={!canEdit || signing} onPress={() => setAgreeing(true)} />}
          </>
        }
      >
        <Text role="small">{contract.new_owner ? t("credit.agreementNewOwner") : resign ? t("credit.agreementNewVersion") : t("credit.agreementAbout")}</Text>
        {date ? (
          <Text role="voucherNote" tone="muted" style={styles.num}>
            {date}
          </Text>
        ) : null}
      </AccountRow>

      {guarantor}

      {capacityRow}

      <LinesTable lines={lines} t={t} lng={lng} />

      {agreeSheet}

      <Sheet open={viewing} onClose={() => setViewing(false)}>
        <ScrollView contentContainerStyle={styles.sheet} keyboardShouldPersistTaps="handled">
          <Text role="boxTitle" accessibilityRole="header">
            {t("commerce.label.commerceAgreement")}
          </Text>
          <Text role="caption" tone="muted">
            {`${contract.signed_at ? t("credit.signed.on", { date: fullDay(contract.signed_at, lng) }) : t("commerce.label.signed")}${
              contract.signed_by_mesita ? ` ${t("credit.signed.byMesita")}` : contract.signed_by_email ? ` ${t("credit.signed.by", { email: contract.signed_by_email })}` : ""
            } · ${t("credit.signed.version", { version: contract.terms_version })}`}
          </Text>
          <Text role="small" tone="muted">
            {contract.signed_text ?? t("credit.agreementTextMissing")}
          </Text>
          <View style={styles.foot2}>
            <Pill head primary label={t("common.label.close")} onPress={() => setViewing(false)} />
          </View>
        </ScrollView>
      </Sheet>
    </>
  );
}

/** The decision notice (web CreditDecisionNotice): drawing it marks it read. */
export function CreditDecisionNotice({
  placeId,
  decision,
  t,
  special = false,
}: {
  placeId: string;
  decision: { lineId: string; decision: "approved" | "rejected"; usdCents: number | null; localCents: number; currency: string; note: string | null };
  t: BusinessT;
  /** MESITA-7726: the decision is on a Future Sales capacity request: it says so,
   *  and it is marked read with its own kind. */
  special?: boolean;
}) {
  const lineId = decision.lineId;
  useEffect(() => {
    // Idempotent on the server; a failed stamp leaves it unread for the next load.
    void attempt(markDecisionSeen(placeId, lineId, special ? "special" : undefined));
  }, [placeId, lineId, special]);
  const approved = decision.decision === "approved";
  const amount = decision.usdCents !== null ? money(decision.usdCents, "USD") : money(decision.localCents, decision.currency);
  return (
    <View style={[styles.card, styles.notice]} accessibilityLiveRegion="polite">
      <View style={[styles.smallMark, { backgroundColor: approved ? colors.statusGreen : colors.statusRed }]}>
        <Icon name={approved ? "circle-check" : "x-circle"} size={20} color={approved ? colors.statusGreenInk : colors.statusRedInk} />
      </View>
      <View style={styles.flex}>
        <Text role="strong">{t(`${special ? "credit.special" : "credit"}.${approved ? "decisionApproved" : "decisionRejected"}`, { amount })}</Text>
        {approved ? (
          <Text role="small" tone="muted">
            {t("credit.decisionLive")}
          </Text>
        ) : (
          <Text role="small" tone="muted">
            {decision.note ? t("credit.decisionReason", { reason: decision.note }) : t("credit.decisionNoReason")}
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.lg, padding: 20, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  notice: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  smallMark: { width: 36, height: 36, borderRadius: radius.lg, alignItems: "center", justifyContent: "center", backgroundColor: colors.fill },
  flex: { flex: 1, minWidth: 0 },
  link: { color: colors.ink, fontWeight: "600", textDecorationLine: "underline" },
  reason: { marginTop: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.lg, backgroundColor: colors.statusRed },
  num: { fontVariant: ["tabular-nums"] },
  sheet: { gap: space.lg, paddingBottom: space.xl },
  foot2: { flexDirection: "row", justifyContent: "flex-end", gap: space.sm, paddingTop: space.md },
  pickBox: { gap: space.sm },
  pickRow: { flexDirection: "row", gap: space.sm },
  pick: { flex: 1, minHeight: 56, justifyContent: "center", paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  pickOn: { backgroundColor: colors.ink, borderColor: colors.ink },
});
