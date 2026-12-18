import { useEffect, useState, type ReactNode } from "react";
import { Alert, Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Sheet } from "@/components/sheet";
import type { StatusTone } from "@/components/status-box";
import { Text } from "@/components/text";
import { businessColors as colors, radius, space } from "@/theme";

import type { BusinessT } from "../access/words";
import { acceptLine, markDecisionSeen, signContract, withdrawLine, type LoyaltyCardsContract } from "./credit-api";
import { acceptQuote, creditLineCase, fullDay, headline, money, type CreditLineCatalog, type CreditLineView } from "./credit";
import { Bar, LinesTable } from "./credit-lines";
import { KNOWN, RequestSheet } from "./credit-request-sheet";
import { AccountRow } from "./account-row";
import type { StepStatus } from "./onboarding";
import { attempt } from "./rules";
import { Pill } from "../components/pill";

// CREDIT (web-business payments/AccountsCard, AgreementRow, CreditLineRow,
// CreditLinesTable, CreditLineRequestDialog, CreditDecisionNotice): the
// Accounts card's rows under Stripe (MESITA-6782): the Commerce agreement, the
// credit line (the eight cases of `creditLineCase`), the lines, then the
// sheets. In setup only step 2's button and its sheet show. A change here
// refetches the whole page, so the Switches move with it. The decisions are ./credit (tested there).

export type CreditInput = {
  placeId: string;
  canEdit: boolean;
  currency: string;
  takesCards: boolean;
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
const SUPPORT = "mailto:support@mesita.ai?subject=Credit%20line";

/** Signed at an older terms version: a new one to sign. */
const needsResign = (c: LoyaltyCardsContract) => !c.signed && (c.outdated ?? !!c.terms_version);
const hasSignature = (c: LoyaltyCardsContract) => !!c.signed_at && !!c.terms_version;

export function CreditBox({
  input,
  refetch,
  onError,
  onStripe,
  t,
  lng,
  setup = null,
  guarantor = null,
}: {
  input: CreditInput;
  /** Reads the page again; false when the read failed. */
  refetch: () => Promise<boolean>;
  onError: (message: string | null) => void;
  /** "Connect Stripe first": the Stripe row's button. */
  onStripe: () => void;
  t: BusinessT;
  lng: string;
  /** Setup's step 2 (web OnboardingView): its state, and only its one button
   *  and sheets; null draws the Accounts card's rows. */
  setup?: StepStatus | null;
  /** The Guarantor row, between the Commerce agreement and the credit line. */
  guarantor?: ReactNode;
}) {
  const { placeId, canEdit, currency, contract, limit, lines, catalog } = input;
  const [openedAt] = useState(() => Date.now());
  const [signing, setSigning] = useState(false);
  const [agreeing, setAgreeing] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [accepting, setAccepting] = useState(false);
  // MESITA-6751: Mesita approved it; live once the owner accepts it.
  const toAccept = lines.find((l) => l.state === "to_accept") ?? null;
  const live = lines.some((l) => l.state === "live");
  const pending = lines.find((l) => l.state === "pending") ?? null;
  const room = limit?.limit_cents != null && live ? headline(limit.limit_cents, limit.outstanding_cents) : null;
  const rowCase = creditLineCase({ limit, lines, catalog, currency, takesCards: input.takesCards, agreementSigned: contract.signed, now: openedAt, formatDay: (iso) => fullDay(iso, lng), t });
  const resign = needsResign(contract);
  // Signed by this page's own "Sign and send" before the page read it back.
  const [signedHere, setSignedHere] = useState(false);

  async function agree() {
    setSigning(true);
    onError(null);
    const r = await attempt(signContract(placeId));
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

  /** "Sign and send" signs the Commerce agreement first (MESITA-6736). Answers
   *  the server's refusal, or null once it is signed. A call with no answer
   *  may have signed: the server's read decides. */
  async function signFirst(): Promise<string | null> {
    const r = await attempt(signContract(placeId));
    if (r.ok) {
      setSignedHere(true);
      return null;
    }
    if (!r.code || r.code === "internal") void refetch();
    return r.error;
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

  // MESITA-6751: the owner's one recorded click. The amount is the line's
  // US$ size at the rate the page read; a rate of another day (rate_changed)
  // rereads the page and waits for a new click.
  function askAccept() {
    const quote = toAccept ? acceptQuote(toAccept, catalog) : null;
    if (!toAccept) return;
    if (!quote) return onError(t("credit.accept.unread"));
    const local = money(quote.local_cents, toAccept.currency);
    const usd = money(quote.usd_cents, "USD");
    const body = quote.source === "identity"
      ? t("credit.accept.bodyUsd", { amount: usd })
      : t("credit.accept.body", { usd, amount: local, rate: Number(quote.rate).toFixed(4), currency: toAccept.currency, date: fullDay(quote.rate_date, lng) });
    Alert.alert(t("credit.accept.title"), `${body}\n\n${t("credit.accept.record", { version: quote.terms_version })}`, [
      { text: t("credit.accept.later"), style: "cancel" },
      {
        text: t("credit.accept.button", { amount: local }),
        onPress: () => {
          setAccepting(true);
          onError(null);
          void attempt(acceptLine(placeId, { lineId: toAccept.id, fxDate: quote.rate_date, termsVersion: quote.terms_version })).then(async (r) => {
            setAccepting(false);
            const read = await refetch();
            if (!r.ok) {
              return onError(r.code === "rate_changed" ? t("credit.accept.rateChanged") : !r.code || !KNOWN.has(r.code) ? `${r.error} (line ${toAccept.id.slice(0, 8)})` : r.error);
            }
            if (!read) onError(t("credit.savedReload"));
          });
        },
      },
    ]);
  }

  const lineState = rowState(rowCase.case, lines);
  const value = room ? (room.over ? t("offers.creditOver", { amount: money(room.cents, currency) }) : t("offers.creditLeft", { amount: money(room.cents, currency) })) : null;
  const busy = withdrawing || requesting || accepting;
  const date = contract.signed_at && (contract.signed || resign) ? fullDay(contract.signed_at, lng) : null;

  const requestSheet = catalog ? (
    <Sheet open={requesting} onClose={() => setRequesting(false)}>
      <RequestSheet
        placeId={placeId}
        catalog={catalog}
        currency={currency}
        lines={lines}
        account={setup === null ? undefined : { needed: !contract.signed && !signedHere, text: contract.text ?? null, sign: signFirst }}
        refetch={refetch}
        onPageError={onError}
        onClose={() => setRequesting(false)}
        t={t}
        lng={lng}
      />
    </Sheet>
  ) : null;

  const agreeSheet = (
    <Sheet open={agreeing} onClose={() => !signing && setAgreeing(false)}>
      <ScrollView contentContainerStyle={styles.sheet} keyboardShouldPersistTaps="handled">
        <Text role="boxTitle" accessibilityRole="header">
          Commerce agreement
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
        <Text role="label">
          Your credits run in {currency} ({CURRENCY_NAME[currency] ?? currency}). Signing fixes it.
        </Text>
        {contract.new_owner && limit && limit.outstanding_cents > 0 ? <Text role="label">{t("credit.agreementOwes", { amount: money(limit.outstanding_cents, currency) })}</Text> : null}
        <View style={styles.foot2}>
          <Pill head label="Cancel" disabled={signing} onPress={() => setAgreeing(false)} />
          <Pill head primary label={signing ? "Signing…" : "Agree"} disabled={signing || !contract.text} onPress={() => void agree()} />
        </View>
      </ScrollView>
    </Sheet>
  );
  // Web OnboardingView's signFirst (MESITA-7108): a line already waits.
  const signOnly = !contract.signed && !signedHere && (pending !== null || toAccept !== null);

  if (setup !== null) {
    const off = !canEdit || !catalog || busy;
    return (
      <>
        {setup === "accept" ? (
          <Pill head primary label={accepting ? "Accepting…" : "Accept"} disabled={off} onPress={askAccept} />
        ) : signOnly && setup === "open" ? (
          <Pill head primary label="Sign" disabled={!canEdit || signing} onPress={() => setAgreeing(true)} />
        ) : setup === "open" || setup === "rejected" ? (
          <Pill head primary label={setup === "rejected" ? "Request again" : "Open account"} disabled={off} onPress={() => setRequesting(true)} />
        ) : null}
        {requestSheet}
        {agreeSheet}
      </>
    );
  }

  return (
    <>
      <AccountRow
        label="Commerce agreement"
        status={contract.signed ? { label: "Signed", tone: "green" } : contract.new_owner ? { label: "New owner", tone: "amber" } : resign ? { label: "New version", tone: "amber" } : { label: "Not signed", tone: "grey" }}
        actions={
          <>
            {hasSignature(contract) ? <Pill label="View agreement" onPress={() => setViewing(true)} /> : null}
            {contract.signed ? null : <Pill label="Sign" primary={input.takesCards} disabled={!canEdit || signing} onPress={() => setAgreeing(true)} />}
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

      <AccountRow
        label="Credit line"
        status={lineState}
        actions={
          rowCase.action === "request" ? (
            <Pill primary label="Request" disabled={busy} onPress={() => setRequesting(true)} />
          ) : rowCase.action === "request_more" ? (
            <Pill label="Request more" disabled={busy} onPress={() => setRequesting(true)} />
          ) : rowCase.action === "accept" ? (
            <Pill primary label={accepting ? "Accepting…" : "Accept"} disabled={busy} onPress={askAccept} />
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
        {rowCase.line ? (
          <Text role="small" tone={rowCase.case === 1 ? "danger" : "muted"}>
            {rowCase.line}
          </Text>
        ) : null}
        {rowCase.link ? (
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => (rowCase.link?.to === "stripe" ? onStripe() : rowCase.link?.to === "agreement" ? setAgreeing(true) : void Linking.openURL(SUPPORT))}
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

      <LinesTable lines={lines} t={t} lng={lng} />

      {agreeSheet}

      <Sheet open={viewing} onClose={() => setViewing(false)}>
        <ScrollView contentContainerStyle={styles.sheet} keyboardShouldPersistTaps="handled">
          <Text role="boxTitle" accessibilityRole="header">
            Commerce agreement
          </Text>
          <Text role="caption" tone="muted">
            {`${contract.signed_at ? t("credit.signed.on", { date: fullDay(contract.signed_at, lng) }) : "Signed"}${
              contract.signed_by_mesita ? ` ${t("credit.signed.byMesita")}` : contract.signed_by_email ? ` ${t("credit.signed.by", { email: contract.signed_by_email })}` : ""
            } · ${t("credit.signed.version", { version: contract.terms_version })}`}
          </Text>
          <Text role="small" tone="muted">
            {contract.signed_text ?? t("credit.agreementTextMissing")}
          </Text>
          <View style={styles.foot2}>
            <Pill head primary label="Close" onPress={() => setViewing(false)} />
          </View>
        </ScrollView>
      </Sheet>

      {requestSheet}
    </>
  );
}

/** The row's state in one box: Pending, Live, Not approved, Not available. */
function rowState(c: number, lines: CreditLineView[]): { label: string; tone: StatusTone } | null {
  const pending = lines.some((l) => l.state === "pending");
  const toAccept = lines.some((l) => l.state === "to_accept");
  const live = lines.some((l) => l.state === "live");
  const lastSigned = lines.filter((l) => l.kind === "signed").sort((a, b) => Date.parse(b.signed_at) - Date.parse(a.signed_at))[0];
  if (c === 2 || c === 3 || c === 4) return { label: "Not available", tone: "grey" };
  if (toAccept && (c === 6 || c === 8)) return { label: "Approved", tone: "amber" };
  if (pending && (c === 6 || c === 8)) return { label: "Pending", tone: "amber" };
  if (c === 7 && lastSigned?.state === "rejected") return { label: "Not approved", tone: "red" };
  if (live && (c === 5 || c === 8)) return { label: "Live", tone: "green" };
  return null;
}

/** The decision notice (web CreditDecisionNotice): drawing it marks it read. */
export function CreditDecisionNotice({
  placeId,
  decision,
  t,
}: {
  placeId: string;
  decision: { lineId: string; decision: "approved" | "rejected"; usdCents: number | null; localCents: number; currency: string; note: string | null };
  t: BusinessT;
}) {
  const lineId = decision.lineId;
  useEffect(() => {
    // Idempotent on the server; a failed stamp leaves it unread for the next load.
    void attempt(markDecisionSeen(placeId, lineId));
  }, [placeId, lineId]);
  const approved = decision.decision === "approved";
  const local = money(decision.localCents, decision.currency);
  // MESITA-6751: an approval's local amount is fixed when the owner accepts
  // it, so the notice names the US$ size and the step left.
  const amount = approved && decision.usdCents !== null
    ? money(decision.usdCents, "USD")
    : decision.usdCents === null || decision.currency === "USD" ? local : `${local} (${money(decision.usdCents, "USD")})`;
  return (
    <View style={[styles.card, styles.notice]} accessibilityLiveRegion="polite">
      <View style={[styles.smallMark, { backgroundColor: approved ? colors.statusGreen : colors.statusRed }]}>
        <Icon name={approved ? "circle-check" : "x-circle"} size={20} color={approved ? colors.statusGreenInk : colors.statusRedInk} />
      </View>
      <View style={styles.flex}>
        <Text role="strong">{approved ? t("credit.decisionApproved", { amount }) : t("credit.decisionRejected", { amount })}</Text>
        {approved ? (
          <Text role="small" tone="muted">
            {t("credit.decisionAccept")}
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
});
