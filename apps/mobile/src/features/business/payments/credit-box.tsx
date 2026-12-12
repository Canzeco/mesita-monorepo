import * as Crypto from "expo-crypto";
import { useEffect, useState } from "react";
import { Alert, Linking, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { Icon } from "@/components/icon";
import { Sheet } from "@/components/sheet";
import { StatusBox, type StatusTone } from "@/components/status-box";
import { Text } from "@/components/text";
import { businessColors as colors, disabledOpacity, maxFontSizeMultiplier, radius, space, type } from "@/theme";

import type { BusinessT } from "../access/words";
import { acceptLine, attemptCredit, markDecisionSeen, requestLine, signContract, withdrawLine, type LoyaltyCardsContract } from "./credit-api";
import {
  acceptQuote,
  afterSend,
  answersFromDraft,
  blockSentence,
  bpsPct,
  closedReason,
  creditLineCase,
  digitsOnly,
  draftFromLast,
  fullDay,
  headline,
  isMoneyQuestion,
  money,
  REQUEST_LIMIT,
  REQUEST_LIMIT_SOON,
  refusedField,
  retryDay,
  shortDay,
  sizeOpen,
  termsChangedSinceLastLine,
  TERMS_CHANGED,
  type AnswerDraft,
  type AnswerValue,
  type CreditLineCatalog,
  type CreditLineView,
  type Question,
} from "./credit";
import { attempt } from "./rules";

// CREDIT (web-business payments/CreditsPanel, AgreementRow, CreditLineRow,
// CreditLinesTable, CreditLineRequestDialog, CreditDecisionNotice): a
// disclosure between Stripe and Buy Credits. The Agreement row, the Credit
// line row (the eight cases of `creditLineCase`), the lines, then the
// sheets. A change here refetches the whole page, so Buy Credits' pause and
// counts move with it. The decisions are ./credit (tested there).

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
const KNOWN = new Set(["rate_changed", "pending_exists", "request_id_conflict", "amount_not_in_catalog", "fx_unavailable", "fx_stale", "not_owner", "stripe_not_charging", "needs_contract", "currency_unsupported", "bad_questionnaire", "terms_changed", "size_locked", "request_limit", "accept_pending", "not_approved", "currency_mismatch"]);

/** Signed at an older terms version: a new one to sign. */
export const needsResign = (c: LoyaltyCardsContract) => !c.signed && (c.outdated ?? !!c.terms_version);
const hasSignature = (c: LoyaltyCardsContract) => !!c.signed_at && !!c.terms_version;

/** Credit opens itself while the setup is unfinished (no current signature
 *  or no live line), as on web. */
export const creditSetupDone = (c: LoyaltyCardsContract, lines: readonly CreditLineView[]) => c.signed && lines.some((l) => l.state === "live");

export function CreditBox({
  input,
  open,
  onToggle,
  refetch,
  onError,
  onStripe,
  t,
  lng,
  part,
}: {
  input: CreditInput;
  open: boolean;
  onToggle: () => void;
  /** Reads the page again; false when the read failed. */
  refetch: () => Promise<boolean>;
  onError: (message: string | null) => void;
  /** "Connect Stripe first": the Stripe box's button. */
  onStripe: () => void;
  t: BusinessT;
  lng: string;
  /** Onboard's step 2 or 3 (web OnboardingView): that one row and its
   *  sheets, under the step's own header; the whole disclosure otherwise. */
  part?: "agreement" | "line";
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

  const summary = [
    contract.signed ? t("offers.agreementSigned") : resign ? t("offers.agreementNew") : t("offers.agreementUnsigned"),
    room
      ? room.over
        ? t("offers.creditOver", { amount: money(room.cents, currency) })
        : t("offers.creditLeft", { amount: money(room.cents, currency) })
      : live
        ? null
        : toAccept
          ? t("credit.row.toAccept", { amount: toAccept.usd_cents !== null ? money(toAccept.usd_cents, "USD") : money(toAccept.local_cents, toAccept.currency) })
        : pending
          ? t("offers.creditWaiting")
          : t("offers.creditNone"),
  ]
    .filter(Boolean)
    .join(" · ");
  const status: { label: string; tone: StatusTone } = !contract.signed
    ? resign
      ? { label: "New version", tone: "amber" }
      : { label: "Not signed", tone: "grey" }
    : live
      ? { label: "Live", tone: "green" }
      : toAccept
        ? { label: "Approved", tone: "amber" }
      : pending
        ? { label: "Pending", tone: "amber" }
        : { label: "No line", tone: "grey" };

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

  return (
    <View style={part ? styles.part : styles.card}>
      {part ? null : (
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onToggle} style={styles.head}>
        <View style={styles.mark}>
          <Icon name="badge-percent" size={22} />
        </View>
        <View style={styles.flex}>
          <Text role="strong" accessibilityRole="header">
            Credit
          </Text>
          <Text role="small" tone="muted">
            {summary}
          </Text>
        </View>
        <StatusBox status={status} />
        <View style={open ? styles.flip : undefined}>
          <Icon name="chevron-down" size={18} color={colors.muted} />
        </View>
      </Pressable>
      )}

      {open || part ? (
        <>
          {part ? null : (
          <Text role="small" tone="muted">
            {t("credit.cardAbout")}
          </Text>
          )}

          {/* The Agreement row. */}
          {part === "line" ? null : (
          <View style={part ? styles.rowBare : styles.row}>
            <View style={styles.rowHead}>
              <View style={styles.smallMark}>
                <Icon name="pen-line" size={18} />
              </View>
              <View style={styles.flex}>
                <Text role="label">Credit Account</Text>
                <Text role="small" tone="muted">
                  {resign ? t("credit.agreementNewVersion") : t("credit.agreementAbout")}
                </Text>
                {hasSignature(contract) ? (
                  <Pressable accessibilityRole="button" onPress={() => setViewing(true)} hitSlop={8}>
                    <Text role="small" style={styles.link}>
                      View agreement
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
            <View style={styles.controls}>
              <View style={styles.stateCol}>
                <StatusBox status={contract.signed ? { label: "Signed", tone: "green" } : resign ? { label: "New version", tone: "amber" } : { label: "Not signed", tone: "grey" }} />
                {date ? (
                  <Text role="caption" tone="muted" style={styles.num}>
                    {date}
                  </Text>
                ) : null}
              </View>
              {contract.signed ? null : <Pill label="Sign" quiet={!input.takesCards} disabled={!canEdit || signing} onPress={() => setAgreeing(true)} />}
            </View>
          </View>

          )}

          {/* The Credit line row. */}
          {part === "agreement" ? null : (
          <View style={part ? styles.rowBare : styles.row}>
            <View style={styles.rowHead}>
              <View style={styles.smallMark}>
                <Icon name="badge-dollar-sign" size={18} />
              </View>
              <View style={styles.flex}>
                <Text role="label">Credit line</Text>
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
              </View>
            </View>
            {room && limit?.limit_cents != null ? <Bar lines={lines} limitCents={limit.limit_cents} outstandingCents={limit.outstanding_cents} /> : null}
            <View style={styles.controls}>
              <View style={styles.stateCol}>
                {lineState ? <StatusBox status={lineState} /> : null}
                {value ? (
                  <Text role="label" tone={room?.over ? "danger" : "ink"} style={styles.num}>
                    {value}
                  </Text>
                ) : lineState ? null : (
                  <Text role="label" tone="muted">
                    —
                  </Text>
                )}
              </View>
              {rowCase.action === "request" ? (
                <Pill label="Request" disabled={busy} onPress={() => setRequesting(true)} />
              ) : rowCase.action === "request_more" ? (
                <Pill label="Request more" quiet disabled={busy} onPress={() => setRequesting(true)} />
              ) : rowCase.action === "accept" ? (
                <Pill label={accepting ? "Accepting…" : "Accept"} disabled={busy} onPress={askAccept} />
              ) : rowCase.action === "withdraw" ? (
                <Pill label={withdrawing ? "Withdrawing…" : "Withdraw"} quiet disabled={busy} onPress={askWithdraw} />
              ) : null}
            </View>
          </View>

          )}

          {part ? null : (
          <>
          <LinesTable lines={lines} t={t} lng={lng} />

          <Text role="caption" tone="muted" style={styles.foot}>
            {t("credit.honored")}
          </Text>
          {!canEdit ? (
            <Text role="small" tone="muted">
              {t("credit.ownerOnly")}
            </Text>
          ) : null}
          </>
          )}
        </>
      ) : null}

      <Sheet open={agreeing} onClose={() => !signing && setAgreeing(false)}>
        <ScrollView contentContainerStyle={styles.sheet}>
          <Text role="heading" accessibilityRole="header">
            Credit Account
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
          <View style={styles.foot2}>
            <Pill label="Cancel" quiet disabled={signing} onPress={() => setAgreeing(false)} />
            <Pill label={signing ? "Signing…" : "Agree"} disabled={signing || !contract.text} onPress={() => void agree()} />
          </View>
        </ScrollView>
      </Sheet>

      <Sheet open={viewing} onClose={() => setViewing(false)}>
        <ScrollView contentContainerStyle={styles.sheet}>
          <Text role="heading" accessibilityRole="header">
            Credit Account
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
            <Pill label="Close" onPress={() => setViewing(false)} />
          </View>
        </ScrollView>
      </Sheet>

      {catalog ? (
        <Sheet open={requesting} onClose={() => setRequesting(false)}>
          <RequestSheet placeId={placeId} catalog={catalog} currency={currency} lines={lines} refetch={refetch} onPageError={onError} onClose={() => setRequesting(false)} t={t} lng={lng} />
        </Sheet>
      ) : null}
    </View>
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

/** One bar across the whole limit: a segment per live line, used in ink, a red cap past the limit. */
function Bar({ lines, limitCents, outstandingCents }: { lines: CreditLineView[]; limitCents: number; outstandingCents: number }) {
  const live = lines.filter((l) => l.state === "live").sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const shown =
    live.length > 20 ? [...live.slice(0, 19), live.slice(19).reduce((s, l) => ({ ...s, local_cents: s.local_cents + l.local_cents, used_cents: s.used_cents + l.used_cents }))] : live;
  const over = Math.max(outstandingCents - limitCents, 0);
  return (
    <View style={styles.bar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {shown.map((l) => (
        <View key={l.id} style={[styles.segment, { flexGrow: l.local_cents }]}>
          <View style={[styles.used, { width: `${l.local_cents > 0 ? Math.min(100, (l.used_cents / l.local_cents) * 100) : 0}%` }]} />
        </View>
      ))}
      {over > 0 ? <View style={[styles.overCap, { flexGrow: over }]} /> : null}
    </View>
  );
}

function lineLabel(l: CreditLineView, t: BusinessT): string {
  if (l.kind === "legacy") return t("credit.table.legacy", { amount: money(l.local_cents, l.currency) });
  if (l.kind === "manual") return t("credit.table.manual", { amount: money(l.local_cents, l.currency) });
  return `${l.usd_cents !== null ? `${money(l.usd_cents, "USD")} = ` : ""}${money(l.local_cents, l.currency)}`;
}

function LinesTable({ lines, t, lng }: { lines: CreditLineView[]; t: BusinessT; lng: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const live = lines.filter((l) => l.state === "live").sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const history = lines.filter((l) => l.state === "rejected" || l.state === "withdrawn" || l.state === "ended").reverse();
  if (live.length === 0 && history.length === 0) return null;
  const summary = live.length === 0 ? "History" : `${t("credit.table.lines", { count: live.length })}${history.length ? " · History" : ""}`;
  const row = (l: CreditLineView, inHistory: boolean) => {
    const expanded = open === l.id;
    const note = l.state === "ended" ? l.end_note : l.decision_note;
    const box: { label: string; tone: StatusTone } =
      l.state === "live" ? { label: "Live", tone: "green" } : l.state === "rejected" ? { label: "Not approved", tone: "red" } : l.state === "ended" ? { label: "Ended", tone: "grey" } : { label: "Withdrawn", tone: "grey" };
    const statusWord =
      l.state === "ended"
        ? t("credit.table.endedOn", { date: fullDay(l.ended_at, lng) })
        : l.state === "rejected"
          ? t("credit.table.notApprovedOn", { date: fullDay(l.decided_at, lng) })
          : t("credit.table.withdrawnOn", { date: fullDay(l.decided_at, lng) });
    const detail = inHistory
      ? t("credit.table.signedStatus", { date: fullDay(l.signed_at, lng), status: statusWord })
      : t("credit.table.signedUsed", { date: fullDay(l.signed_at, lng), amount: money(l.used_cents, l.currency) });
    const facts: [string, string][] = [
      ...(l.kind === "signed"
        ? [["Rate", l.fx_source === "identity" ? t("credit.table.noConversion") : t("credit.table.rateSent", { rate: l.fx_rate, currency: l.currency, date: shortDay(l.fx_date, lng) })] as [string, string]]
        : []),
      ["Terms", l.terms_version],
      ["Disclosed range", t("credit.table.range", { min: bpsPct(l.fee_min_bps), max: bpsPct(l.fee_max_bps) })],
      ...(l.signed_by_email ? [["Signed by", l.signed_by_email] as [string, string]] : []),
      ...(note ? [["Note", note] as [string, string]] : []),
    ];
    return (
      <View key={l.id} style={styles.lineRow}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setOpen(expanded ? null : l.id)} style={styles.lineHead}>
          <Text role="small" tone="muted" style={[styles.seq, styles.num]}>
            {l.seq ?? "—"}
          </Text>
          <View style={styles.flex}>
            <View style={styles.titleRow}>
              <Text role={inHistory ? "small" : "label"} tone={inHistory ? "muted" : "ink"} style={styles.num}>
                {lineLabel(l, t)}
              </Text>
              <StatusBox status={box} />
            </View>
            <Text role="caption" tone="muted">
              {detail}
            </Text>
          </View>
          {inHistory ? null : (
            <View style={styles.left}>
              <Text role="label" style={styles.num}>
                {money(l.remaining_cents, l.currency)}
              </Text>
              <Text role="caption" tone="muted">
                {t("credit.table.left")}
              </Text>
            </View>
          )}
          <View style={expanded ? styles.flip : undefined}>
            <Icon name="chevron-down" size={16} color={colors.muted} />
          </View>
        </Pressable>
        {expanded ? (
          <View style={styles.facts}>
            {facts.map(([k, v]) => (
              <View key={k} style={styles.fact}>
                <Text role="caption" tone="muted" style={styles.factKey}>
                  {k}
                </Text>
                <Text role="caption" tone="muted" style={styles.flex}>
                  {v}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    );
  };
  return (
    <View style={styles.table}>
      <View style={styles.between}>
        <Text role="label">{summary}</Text>
        {live.length > 0 ? (
          <Text role="caption" tone="muted">
            {t("credit.linesOldestFirst")}
          </Text>
        ) : null}
      </View>
      {live.map((l) => row(l, false))}
      {history.map((l) => row(l, true))}
    </View>
  );
}

/** "Request a credit line" (web CreditLineRequestDialog): the USD sizes,
 *  the local amount and frozen rate, the server's questions, the fee, the
 *  terms, Sign and send. One request id per amount and answers; a send
 *  with no answer keeps it, so a retry replays the same request. */
function RequestSheet({
  placeId,
  catalog,
  currency,
  lines,
  refetch,
  onPageError,
  onClose,
  t,
  lng,
}: {
  placeId: string;
  catalog: CreditLineCatalog;
  currency: string;
  lines: CreditLineView[];
  refetch: () => Promise<boolean>;
  onPageError: (message: string) => void;
  onClose: () => void;
  t: BusinessT;
  lng: string;
}) {
  const termsChanged = termsChangedSinceLastLine(lines, catalog);
  const [usd, setUsd] = useState<number | null>(null);
  const [requestId, setRequestId] = useState(() => Crypto.randomUUID());
  const [draft, setDraft] = useState<AnswerDraft>(() => (catalog.questionnaire ? draftFromLast(catalog.questionnaire) : {}));
  const [badField, setBadField] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [limitRetryAt, setLimitRetryAt] = useState<string | null>(null);
  const [showTerms, setShowTerms] = useState(termsChanged);
  const option = catalog.options.find((o) => o.usd_cents === usd) ?? null;
  const optionOpen = option !== null && sizeOpen(option);
  const closed = catalog.options.filter((o) => !sizeOpen(o));
  const questions = catalog.questionnaire?.questions ?? [];

  function pick(cents: number) {
    if (cents !== usd) setRequestId(Crypto.randomUUID());
    setUsd(cents);
  }

  function answer(key: string, value: string | boolean) {
    if (draft[key] === value) return;
    setDraft((d) => ({ ...d, [key]: value }));
    setRequestId(Crypto.randomUUID());
    if (badField === key) {
      setBadField(null);
      setError(null);
    }
  }

  async function send() {
    if (!option) return;
    let questionnaire: Record<string, AnswerValue> | null = null;
    if (questions.length > 0) {
      const built = answersFromDraft(questions, draft, { blank: (label) => t("credit.answerBlank", { label }), whole: (label) => t("credit.answerWhole", { label }) });
      if (!built.ok) {
        setBadField(built.field);
        setError(built.error);
        return;
      }
      questionnaire = built.answers;
    }
    setSending(true);
    setError(null);
    setBadField(null);
    const r = await attemptCredit(requestLine(placeId, { requestId, usdCents: option.usd_cents, fxDate: catalog.fx?.rate_date ?? null, termsVersion: catalog.terms.version, questionnaire, lang: lng }));
    setSending(false);
    const extra = r.ok ? null : r.extra;
    if (!r.ok && r.code === "bad_questionnaire") setBadField(refusedField(extra, questions));
    const next = afterSend(
      r.ok ? { ok: true } : { ok: false, error: r.error, code: r.code ?? null, extra },
      questions.map((q) => q.key),
      { usdCents: option.usd_cents, t },
    );
    if (next.openTerms) setShowTerms(true);
    const traced = (msg: string) => (!r.ok && (!r.code || !KNOWN.has(r.code)) ? `${msg} (request ${requestId.slice(0, 8)})` : msg);
    if (next.newRequestId) setRequestId(Crypto.randomUUID());
    setLimitRetryAt(next.limitRetryAt ?? null);
    if (next.dialogError) setError(traced(next.dialogError));
    if (next.pageError) onPageError(traced(next.pageError));
    if (next.close) onClose();
    if (next.refresh) {
      const read = await refetch();
      if (!read && r.ok) onPageError(t("credit.savedReload"));
    }
  }

  const limitDay = retryDay(limitRetryAt, lng);
  const shownError = error === REQUEST_LIMIT ? (limitDay ? t(REQUEST_LIMIT, { date: limitDay }) : t(REQUEST_LIMIT_SOON)) : error === TERMS_CHANGED ? t(TERMS_CHANGED) : error;

  return (
    <View style={styles.flex}>
      <ScrollView contentContainerStyle={styles.sheet} keyboardShouldPersistTaps="handled">
        <Text role="heading" accessibilityRole="header">
          Request a credit line
        </Text>
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Amount">
          {catalog.options.map((o) => {
            const isOpen = sizeOpen(o);
            const on = usd === o.usd_cents;
            return (
              <Pressable
                key={o.usd_cents}
                accessibilityRole="radio"
                accessibilityState={{ checked: on, disabled: sending || !isOpen }}
                disabled={sending || !isOpen}
                onPress={() => pick(o.usd_cents)}
                style={[styles.chip, on ? styles.chipOn : styles.chipOff, !isOpen && styles.dimmer]}
              >
                <Text role="button" tone={on ? "onBusiness" : "ink"} style={!isOpen ? styles.struck : undefined}>
                  {money(o.usd_cents, "USD")}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {closed.map((o) => {
          const why = closedReason(o);
          return (
            <Text key={o.usd_cents} role="caption" tone="muted">
              {t(why.key, why.values)}
            </Text>
          );
        })}
        {catalog.fx ? (
          option && optionOpen ? (
            <View>
              <Text role="heading" style={styles.num}>{`= ${money(option.local_cents, currency)}`}</Text>
              {catalog.fx.source === "identity" ? null : (
                <Text role="small" tone="muted">
                  {t("credit.rateFrozen", { rate: Number(catalog.fx.rate).toFixed(4), currency, date: shortDay(catalog.fx.rate_date, lng) })}
                </Text>
              )}
            </View>
          ) : (
            <Text role="small" tone="muted">
              {t("credit.pickAmount")}
            </Text>
          )
        ) : (
          <Text role="small" tone="danger">
            {catalog.fx_error?.error ?? t("credit.fxError")}
          </Text>
        )}
        {questions.length > 0 ? (
          <View style={styles.questions}>
            <Text role="small" tone="muted">
              {t("credit.aboutBusiness")}
            </Text>
            {questions.map((q) => (
              <QuestionField key={q.key} q={q} currency={currency} value={draft[q.key]} bad={badField === q.key} disabled={sending} onAnswer={(v) => answer(q.key, v)} t={t} />
            ))}
          </View>
        ) : null}
        <Text role="small" tone="muted">
          {t("credit.fee", { today: bpsPct(catalog.fee.fee_bps) })}
        </Text>
        {termsChanged ? (
          <View style={styles.amber}>
            <Text role="small" tone="statusAmberInk">
              {t("credit.termsChanged")}
            </Text>
          </View>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: showTerms }} onPress={() => setShowTerms((v) => !v)} hitSlop={8}>
          <Text role="small" style={styles.link}>
            {showTerms ? "Hide terms" : "Read terms"}
          </Text>
        </Pressable>
        {showTerms ? (
          <View style={styles.terms}>
            <Text role="caption">{catalog.terms.text}</Text>
          </View>
        ) : null}
        <Text role="small" tone="muted">
          {t("credit.signingAs", { name: catalog.signer.name ?? catalog.signer.email ?? "the owner" })}
        </Text>
      </ScrollView>
      {!catalog.can_request ? (
        <View style={styles.amber}>
          <Text role="small" tone="statusAmberInk">
            {blockSentence(catalog.blocked_by, t) ?? t("credit.block.closed")}
          </Text>
        </View>
      ) : null}
      {shownError ? (
        <Text role="small" tone="danger" accessibilityRole="alert" style={styles.sheetError}>
          {shownError}
        </Text>
      ) : null}
      <View style={styles.foot2}>
        <Pill label="Cancel" quiet disabled={sending} onPress={onClose} />
        <Pill label={sending ? "Sending…" : "Sign and send"} disabled={!option || !optionOpen || !catalog.fx || sending || !catalog.can_request} onPress={() => void send()} />
      </View>
    </View>
  );
}

/** "MX$" · "US$": what the one money format puts in front of an amount. */
function currencyPrefix(currency: string): string {
  const zero = money(0, currency);
  return zero.endsWith("0") && zero.length > 1 ? zero.slice(0, -1) : `${currency.toUpperCase()} `;
}

function QuestionField({
  q,
  currency,
  value,
  bad,
  disabled,
  onAnswer,
  t,
}: {
  q: Question;
  currency: string;
  value: string | boolean | undefined;
  bad: boolean;
  disabled: boolean;
  onAnswer: (value: string | boolean) => void;
  t: BusinessT;
}) {
  const text = typeof value === "string" ? value : "";
  const label = (
    <Text role="label" tone={bad ? "danger" : "ink"}>
      {q.label}
    </Text>
  );
  const hint = q.hint ? (
    <Text role="caption" tone="muted">
      {q.hint}
    </Text>
  ) : null;
  if (q.kind === "boolean" || q.kind === "choice") {
    const options: { value: string | boolean; label: string }[] =
      q.kind === "boolean"
        ? [
            { value: true, label: "Yes" },
            { value: false, label: "No" },
          ]
        : q.options;
    return (
      <View style={styles.question}>
        {label}
        {q.kind === "choice" && text === "" ? (
          <Text role="caption" tone="muted">
            {t("credit.pickOne")}
          </Text>
        ) : null}
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={q.label}>
          {options.map((o) => {
            const on = value === o.value;
            return (
              <Pressable
                key={String(o.value)}
                accessibilityRole="radio"
                accessibilityState={{ checked: on, disabled }}
                disabled={disabled}
                onPress={() => onAnswer(o.value)}
                style={[styles.chip, on ? styles.chipOn : styles.chipOff]}
              >
                <Text role="button" tone={on ? "onBusiness" : "ink"}>
                  {o.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {hint}
      </View>
    );
  }
  const moneyField = isMoneyQuestion(q);
  return (
    <View style={styles.question}>
      {label}
      <View style={[styles.input, bad && styles.inputBad]}>
        {moneyField ? <Text tone="muted">{currencyPrefix(currency)}</Text> : null}
        <TextInput
          accessibilityLabel={moneyField ? `${q.label}, in ${currency.toUpperCase()}` : q.label}
          editable={!disabled}
          value={text}
          maxLength={q.kind === "text" ? q.max : undefined}
          keyboardType={q.kind === "integer" ? "number-pad" : "default"}
          autoComplete="off"
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          placeholderTextColor={colors.muted}
          onChangeText={(v) => onAnswer(q.kind === "integer" ? digitsOnly(v, q.min < 0) : v)}
          style={styles.bare}
        />
      </View>
      {hint}
    </View>
  );
}

function Pill({ label, onPress, disabled = false, quiet = false }: { label: string; onPress: () => void; disabled?: boolean; quiet?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.pill, quiet ? styles.chipOff : styles.chipOn, (pressed || disabled) && styles.dim]}
    >
      <Text role="button" tone={quiet ? "ink" : "onBusiness"}>
        {label}
      </Text>
    </Pressable>
  );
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
  head: { flexDirection: "row", alignItems: "center", gap: space.md },
  mark: { width: 40, height: 40, borderRadius: radius.xl, alignItems: "center", justifyContent: "center", backgroundColor: colors.fill },
  smallMark: { width: 36, height: 36, borderRadius: radius.lg, alignItems: "center", justifyContent: "center", backgroundColor: colors.fill },
  flex: { flex: 1, minWidth: 0 },
  flip: { transform: [{ rotate: "180deg" }] },
  part: { gap: space.lg },
  rowBare: { gap: space.md },
  row: { gap: space.md, paddingTop: space.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  rowHead: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  controls: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: space.md },
  stateCol: { gap: 4, alignItems: "flex-start" },
  link: { color: colors.ink, fontWeight: "600", textDecorationLine: "underline" },
  reason: { marginTop: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.lg, backgroundColor: colors.statusRed },
  num: { fontVariant: ["tabular-nums"] },
  bar: { height: 8, flexDirection: "row", gap: 2, borderRadius: 4, overflow: "hidden" },
  segment: { flexBasis: 0, minWidth: 4, backgroundColor: colors.fill, overflow: "hidden" },
  used: { height: "100%", backgroundColor: colors.ink },
  overCap: { flexBasis: 0, minWidth: 4, backgroundColor: colors.danger },
  table: { gap: space.sm, paddingTop: space.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  between: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: space.sm },
  lineRow: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  lineHead: { minHeight: 44, flexDirection: "row", alignItems: "flex-start", gap: space.md, paddingVertical: space.md },
  seq: { width: 20 },
  titleRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
  left: { alignItems: "flex-end" },
  facts: { gap: 4, paddingLeft: 32, paddingBottom: space.md },
  fact: { flexDirection: "row", gap: space.md },
  factKey: { width: 110 },
  foot: { paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  sheet: { gap: space.lg, paddingBottom: space.xl },
  foot2: { flexDirection: "row", justifyContent: "flex-end", gap: space.sm, paddingTop: space.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chip: { height: 40, justifyContent: "center", paddingHorizontal: 14, borderRadius: radius.full },
  chipOn: { backgroundColor: colors.business },
  chipOff: { backgroundColor: colors.fill },
  dimmer: { opacity: 0.4 },
  struck: { textDecorationLine: "line-through" },
  questions: { gap: space.lg, paddingTop: space.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  question: { gap: 6 },
  input: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  inputBad: { borderColor: colors.danger },
  bare: { flex: 1, ...type.body, color: colors.ink, paddingVertical: 10 },
  amber: { padding: space.md, borderRadius: radius.lg, backgroundColor: colors.statusAmber },
  terms: { padding: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.fillSoft },
  sheetError: { paddingTop: space.sm },
  pill: { height: 40, justifyContent: "center", paddingHorizontal: space.lg, borderRadius: radius.full },
  dim: { opacity: disabledOpacity },
});
