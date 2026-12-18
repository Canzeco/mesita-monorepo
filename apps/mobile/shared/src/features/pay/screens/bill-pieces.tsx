import type { ComponentRef, ReactNode, RefObject } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import QRCode from "react-native-qrcode-svg";

import { Icon } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Switch } from "@/components/switch";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { guestTag } from "@/lib/i18n/date-tag";
import { useT } from "@/lib/i18n/useT";
import { colors, disabledOpacity, pressedStyle, radius, space } from "@/theme";

import type { PayCode } from "../api";
import type { BillNotice } from "../bill-notice";
import { cardDots } from "../method";
import type { PayChoice, PayPick } from "../pay-choice";
import { hasCredits, type PayPlace } from "../places";
import type { GuestBill } from "../visit";
import { PlacePhoto } from "./photo";

// PAY BILL, DRAWN (MESITA-7096): the pieces of the approved boards, on white.
// Each one draws what it is given; code-screen.tsx holds the bill, the reads and the
// answers.

const minus = (cents: number, currency: string) => `−${moneyLabel(cents, currency)}`;

/** The one notice, read aloud when it changes. */
export function Notice({ notice }: { notice: BillNotice }) {
  const ink = notice.tone === "amber" ? "statusAmberInk" : notice.tone === "red" ? "statusRedInk" : "ink";
  const ground = notice.tone === "amber" ? colors.statusAmber : notice.tone === "red" ? colors.statusRed : colors.fill;
  return (
    <View style={[styles.notice, { backgroundColor: ground }]} accessibilityLiveRegion="polite">
      <Text role="label" tone={ink}>{notice.text}</Text>
    </View>
  );
}

/** A label and its value, on the black box or on white. */
export function Line({ label, value, bold = false, tone = "ink" }: { label: string; value: string; bold?: boolean; tone?: "ink" | "onPayBill" | "muted" }) {
  return (
    <View style={styles.line} accessible accessibilityLabel={`${label}, ${value}`}>
      <Text role={bold ? "payLine" : tone === "onPayBill" ? "strong" : "body"} tone={tone} style={styles.grow}>{label}</Text>
      <Text role={bold ? "payLine" : tone === "onPayBill" ? "strong" : "body"} tone={tone} style={styles.value}>{value}</Text>
    </View>
  );
}

/** The QR the waiter scans, with the guest's credits at this place under it. */
export function QrBox({ code, failed, credits, onRetry }: { code: PayCode | null; failed: boolean; credits: string | null; onRetry: () => void }) {
  const t = useT();
  const { width } = useWindowDimensions();
  const size = Math.min(294, width - 112);
  return (
    <View style={[styles.black, styles.centered]}>
      <Text role="payTitle" tone="onPayBill" style={styles.center}>{t("pay.code.showWaiter")}</Text>
      <View style={[styles.qr, { minHeight: size + 32, width: size + 32 }]}>
        {code ? (
          <View accessible accessibilityRole="image" accessibilityLabel={t("pay.label.yourMesitaQr")}>
            <QRCode value={code.url} size={size} color={colors.ink} backgroundColor={colors.paper} />
          </View>
        ) : failed ? (
          <Pressable accessibilityRole="button" onPress={onRetry} style={styles.retry}>
            <Text role="payLine">{t("pay.checkoutRetry")}</Text>
          </Pressable>
        ) : (
          <View style={styles.loading}>
            <Spinner />
            <Text role="small" tone="muted">{t("pay.code.loadingQr")}</Text>
          </View>
        )}
      </View>
      {credits ? <Text role="body" tone="onPayBill" style={styles.center}>{t("pay.bill.creditsHere", { amount: credits })}</Text> : null}
    </View>
  );
}

/** YOUR CREDITS (MESITA-5194): every place the guest holds credits at, most
 *  first, when Pay Bill opened with no place. Nothing with none. */
export function YourCredits({ places }: { places: PayPlace[] }) {
  const t = useT();
  const held = places.filter(hasCredits).sort((a, b) => (b.available_cents ?? 0) - (a.available_cents ?? 0));
  if (held.length === 0) return null;
  return (
    <View style={styles.box}>
      <Text role="payLine" style={styles.boxTitle}>{t("pay.code.yourCredits")}</Text>
      {held.map((p) => (
        <View key={p.place_id} style={[styles.row, styles.ruled]}>
          <PlacePhoto place={p} size={36} />
          <Text role="strong" numberOfLines={1} style={styles.grow}>{p.name ?? t("pay.code.aPlace")}</Text>
          <Text role="payLine">{moneyLabel(p.available_cents ?? 0, p.currency ?? "mxn")}</Text>
        </View>
      ))}
    </View>
  );
}

/** ONE AMOUNT IN THE MIDDLE OF THE PAGE: what is said about it over it, one
 *  line under it, and a ring while someone else has the next move. */
export function Stage({ kicker, title, amount, line, waiting = false }: { kicker?: string; title?: string; amount: string | null; line?: string | null; waiting?: boolean }) {
  return (
    <View style={styles.stage} accessibilityLiveRegion="polite">
      {kicker ? <Text role="payKicker" tone="muted" style={styles.center}>{kicker}</Text> : null}
      {title ? <Text role="payTitle" style={styles.center}>{title}</Text> : null}
      {amount ? <Text role="payHuge" numberOfLines={1} adjustsFontSizeToFit style={styles.center}>{amount}</Text> : null}
      {line ? <Text role="body" tone="muted" style={styles.center}>{line}</Text> : null}
      {waiting ? <View style={styles.ringing}><Spinner size="md" /></View> : null}
    </View>
  );
}

/** The bill, the tip, the guest's credits with their switch, and what is left
 *  to pay. `bill` is already with or without the credits (quoteWith);
 *  `credits` is what they would take, 0 with none here. */
export function BillLines({ bill, credits, using, locked, onUse }: { bill: GuestBill; credits: number; using: boolean; locked: boolean; onUse: () => void }) {
  const t = useT();
  const quote = bill.quote;
  if (!quote) return null;
  return (
    <View style={[styles.black, styles.lines]}>
      <Line tone="onPayBill" label={t("pay.code.rowBill")} value={moneyLabel(bill.billCents ?? 0, bill.currency)} />
      {bill.tipCents > 0 ? <Line tone="onPayBill" label={t("pay.code.rowTip")} value={moneyLabel(bill.tipCents, bill.currency)} /> : null}
      {credits > 0 ? (
        <View style={[styles.line, styles.middle]}>
          <Text role="strong" tone="onPayBill" style={styles.shrink}>{t("pay.bill.useCredits")}</Text>
          <Switch on={using} pending={locked} onPress={onUse} label={t("pay.bill.useCredits")} onColor={colors.pay} offColor={colors.onInkTrack} />
          <Text role="strong" tone="onPayBill" style={styles.big}>{using ? minus(credits, bill.currency) : moneyLabel(0, bill.currency)}</Text>
        </View>
      ) : null}
      <View style={[styles.total, styles.line, styles.middle]} accessible accessibilityLiveRegion="polite" accessibilityLabel={`${t("pay.bill.youPay")}, ${moneyLabel(quote.outsideCents, bill.currency)}`}>
        <Text role="payLine" tone="onPayBill" numberOfLines={1}>{t("pay.bill.youPay")}</Text>
        <Text role="payTotal" tone="onPayBill" numberOfLines={1} adjustsFontSizeToFit style={styles.big}>{moneyLabel(quote.outsideCents, bill.currency)}</Text>
      </View>
    </View>
  );
}

/** THE QUESTION (MESITA-6785, MESITA-7096): the saved card or the table, one
 *  box each, as payChoice has it. A card that was refused says so in its own
 *  box, in red, with Change beside it. */
export function HowToPay({ choice, currency, busy, onPick, onChange, onRetry, onAdd }: { choice: PayChoice; currency: string; busy: boolean; onPick: (pick: PayPick) => void; onChange: () => void; onRetry: () => void; onAdd: () => void }) {
  const t = useT();
  if (choice.ask === "credits") {
    return (
      <View style={[styles.option, styles.covers]} accessible>
        <Text role="payLine">{t("pay.bill.coversAll")}</Text>
        <Text role="small" tone="muted">{t("pay.bill.nothingElse")}</Text>
      </View>
    );
  }
  const off = busy || choice.locked;
  const { card, message } = choice;
  const said = (at: "card" | "table") => (message?.at === at ? message.text : null);
  const option = (o: { on: boolean; title: string; line: string | null; wrong: string | null; change?: boolean; onPress: () => void }) => {
    const refused = o.wrong !== null && !o.on && o.change === true;
    const change = o.change ? (
      <Pressable accessibilityRole="button" accessibilityLabel={t("bids.card.title")} accessibilityState={{ disabled: off }} disabled={off} onPress={onChange} hitSlop={12} style={({ pressed }) => [styles.change, pressed && pressedStyle]}>
        <Text role={refused ? "label" : "small"} tone={refused ? "ink" : "muted"} style={styles.underlined}>{t("bids.card.change")}</Text>
      </Pressable>
    ) : null;
    return (
      <View style={[styles.option, o.on && styles.optionOn, refused && styles.optionWrong, off && styles.off]}>
        {/* The whole box picks it; Change sits over it. */}
        <Pressable
          accessibilityRole="radio"
          accessibilityLabel={`${o.title}. ${o.wrong ?? o.line ?? ""}`}
          accessibilityState={{ checked: o.on, disabled: off }}
          disabled={off}
          onPress={o.onPress}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.grow} pointerEvents="box-none">
          <Text role="payLine" style={styles.through}>{o.title}</Text>
          {o.wrong ? <Text role="small" tone="danger" accessibilityLiveRegion="polite" style={styles.through}>{o.wrong}</Text> : o.line ? <Text role="small" tone="muted" style={styles.through}>{o.line}</Text> : null}
          {refused ? null : change}
        </View>
        {refused ? change : (
          <View style={[styles.ring, o.on && styles.ringOn, styles.through]}>{o.on ? <Icon name="check" size={16} strokeWidth={3} color={colors.onPayBill} /> : null}</View>
        )}
      </View>
    );
  };
  const link = (icon: "plus" | "rotate-cw", label: string, onPress: () => void) => (
    <Pressable accessibilityRole="button" disabled={off} onPress={onPress} style={({ pressed }) => [styles.option, off && styles.off, pressed && pressedStyle]}>
      <Text role="payLine" style={styles.grow}>{label}</Text>
      <Icon name={icon} size={20} strokeWidth={2.25} />
    </Pressable>
  );
  return (
    <View style={styles.options} accessibilityRole="radiogroup">
      <Text role="payKicker" tone="muted" style={styles.ask}>{t("pay.bill.payWith", { amount: moneyLabel(choice.cents, currency) })}</Text>
      {card?.state === "ready"
        ? option({ on: choice.chosen?.kind === "card", title: cardDots(card.card), line: null, wrong: said("card"), change: true, onPress: () => onPick({ kind: "card", id: card.card.id }) })
        : null}
      {card?.state === "loading" ? (
        <View style={styles.option}>
          <Text role="small" tone="muted" style={styles.grow}>{t("pay.choice.cardsLoading")}</Text>
          <Spinner />
        </View>
      ) : null}
      {option({ on: choice.chosen?.kind === "table", title: t("pay.choice.cashOrTerminal"), line: t("pay.bill.atTable"), wrong: said("table"), onPress: () => onPick({ kind: "table" }) })}
      {card?.state === "failed" ? link("rotate-cw", t("pay.choice.cardsFailed"), onRetry) : null}
      {card?.state === "add" ? link("plus", t("pay.choice.addCard"), onAdd) : null}
    </View>
  );
}

/** "Wrong amount" and "Not my bill", side by side. */
export function Links({ links }: { links: { label: string; disabled: boolean; onPress: () => void }[] }) {
  return (
    <View style={styles.links}>
      {links.map((link) => (
        <Pressable key={link.label} accessibilityRole="button" accessibilityState={{ disabled: link.disabled }} disabled={link.disabled} onPress={link.onPress} style={({ pressed }) => [styles.link, link.disabled && styles.off, pressed && pressedStyle]}>
          <Text role="small" tone="muted" style={styles.underlined}>{link.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** What a paid bill says: its date, its lines and how it was paid. The page
 *  and Share receipt read the same ones. */
function receiptOf(bill: GuestBill, card: string | null, t: ReturnType<typeof useT>) {
  const money = (cents: number) => moneyLabel(cents, bill.currency);
  const credits = bill.quote?.creditCents ?? 0;
  const outside = bill.quote?.outsideCents ?? 0;
  const at = new Date(bill.paidAt ?? "");
  const when = Number.isNaN(at.getTime())
    ? null
    : `${at.toLocaleDateString(guestTag(), { day: "numeric", month: "short", year: "numeric" })} · ${at.toLocaleTimeString(guestTag(), { hour: "2-digit", minute: "2-digit", hour12: false })}`;
  return {
    total: money((bill.billCents ?? 0) + bill.tipCents),
    when,
    lines: [
      { label: t("pay.code.rowBill"), value: money(bill.billCents ?? 0) },
      { label: t("pay.code.rowTip"), value: money(bill.tipCents) },
    ],
    paid: [
      ...(credits > 0 ? [{ label: t("app.label.credits"), value: money(credits) }] : []),
      ...(outside > 0 ? [{ label: bill.tender === "card" ? (card ?? t("pay.bill.card")) : t("pay.bill.atTable"), value: money(outside) }] : []),
    ],
  };
}

/** The receipt as plain words, for Share receipt. */
export function receiptText(bill: GuestBill, card: string | null, t: ReturnType<typeof useT>): string {
  const r = receiptOf(bill, card, t);
  const row = (l: { label: string; value: string }) => `${l.label}: ${l.value}`;
  return [
    `Mesita · ${bill.place.name ?? t("pay.code.aPlace")}`,
    t("pay.label.paid", { total: r.total, when: r.when ? ` · ${r.when}` : "" }),
    ...r.lines.map(row),
    `${t("pay.bill.paidWith")}: ${r.paid.map((l) => `${l.label} ${l.value}`).join(" + ")}`,
  ].join("\n");
}

/** THE RECEIPT: the whole amount and its date, the bill and the tip, how it
 *  was paid, and the credits left here once a read made after the payment
 *  says so. */
export function PaidPage({ bill, card, left }: { bill: GuestBill; card: string | null; left: string | null }) {
  const t = useT();
  const r = receiptOf(bill, card, t);
  return (
    <View style={[styles.box, styles.receipt]} accessibilityLiveRegion="polite">
      <View style={[styles.centered, styles.tight]}>
        <View style={styles.paid}>
          <Text role="paySmall" tone="onPay">{t("pay.label.paid2")}</Text>
        </View>
        <Text role="payHuge" numberOfLines={1} adjustsFontSizeToFit style={styles.center}>{r.total}</Text>
        {r.when ? <Text role="small" tone="muted" style={styles.center}>{r.when}</Text> : null}
      </View>
      <View style={[styles.part, styles.lines]}>
        {r.lines.map((l) => <Line key={l.label} {...l} />)}
        <Line bold label={t("pay.bill.total")} value={r.total} />
      </View>
      {r.paid.length > 0 ? (
        <View style={[styles.part, styles.lines]}>
          <Text role="small" tone="muted">{t("pay.bill.paidWith")}</Text>
          {r.paid.map((l) => <Line key={l.label} {...l} />)}
        </View>
      ) : null}
      {left !== null ? (
        <View style={styles.part}>
          <Line tone="muted" label={t("pay.bill.leftHere")} value={left} />
        </View>
      ) : null}
    </View>
  );
}

/** CHECKOUT ENDED (MESITA-5780, MESITA-7096): one red box with why, what came
 *  back, and what to do with money already given at the table. */
export function EndedPage({ why, already, heading }: { why: string; already: string | null; heading: RefObject<ComponentRef<typeof View> | null> }) {
  const t = useT();
  return (
    <View style={styles.red}>
      <View ref={heading} accessible accessibilityRole="header">
        <Text role="title" tone="onInk">{t("pay.checkoutEnded")}</Text>
      </View>
      <Text role="body" tone="onInk">{why}</Text>
      {already ? <Text role="body" tone="onInk" style={styles.already}>{already}</Text> : null}
    </View>
  );
}

/** A quiet line under the page: test mode. */
export function FootLine({ children }: { children: ReactNode }) {
  return <Text role="caption" tone="muted" style={styles.center}>{children}</Text>;
}

const styles = StyleSheet.create({
  notice: { borderRadius: radius.lg, paddingHorizontal: space.lg, paddingVertical: space.md },
  black: { borderRadius: radius.xl, padding: space.lg, gap: space.md, backgroundColor: colors.payBill },
  red: { borderRadius: radius.xl, padding: space.lg, gap: space.sm, backgroundColor: colors.danger },
  already: { marginTop: space.md },
  centered: { alignItems: "center", gap: space.lg },
  tight: { gap: space.xs },
  center: { textAlign: "center" },
  stage: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.sm, paddingVertical: space.xl },
  ringing: { marginTop: space.sm },
  box: { borderRadius: radius.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper, overflow: "hidden" },
  boxTitle: { paddingHorizontal: space.lg, paddingVertical: space.md },
  receipt: { padding: space.lg, gap: space.lg },
  paid: { paddingHorizontal: space.md, paddingVertical: space.xs, borderRadius: radius.full, backgroundColor: colors.pay },
  part: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.lg },
  row: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  ruled: { borderTopWidth: 1, borderTopColor: colors.border },
  grow: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  options: { gap: space.md },
  ask: { marginTop: space.xs },
  option: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: space.lg, paddingVertical: space.md, backgroundColor: colors.paper },
  // The thicker edge takes its point back from the inside: the words never move.
  optionOn: { borderWidth: 2, borderColor: colors.payBill, paddingHorizontal: space.lg - 1, paddingVertical: space.md - 1 },
  optionWrong: { borderColor: colors.danger },
  covers: { flexDirection: "column", alignItems: "flex-start", justifyContent: "center", gap: 2 },
  through: { pointerEvents: "none" },
  change: { alignSelf: "flex-start" },
  underlined: { textDecorationLine: "underline" },
  value: { textAlign: "right", flexShrink: 1 },
  line: { flexDirection: "row", justifyContent: "space-between", gap: space.md },
  lines: { gap: space.sm },
  middle: { alignItems: "center" },
  total: { borderTopWidth: 1, borderTopColor: colors.onInkWash, paddingTop: space.md },
  big: { flex: 1, textAlign: "right" },
  qr: { alignItems: "center", justifyContent: "center", borderRadius: radius.lg, padding: space.lg, backgroundColor: colors.paper },
  retry: { minHeight: 48, justifyContent: "center", paddingHorizontal: space.xl, borderRadius: radius.full, borderWidth: 1, borderColor: colors.ringRest },
  loading: { alignItems: "center", gap: space.sm },
  ring: { width: 24, height: 24, borderRadius: 12, borderWidth: 1, borderColor: colors.ringRest, alignItems: "center", justifyContent: "center" },
  ringOn: { borderColor: colors.payBill, backgroundColor: colors.payBill },
  off: { opacity: disabledOpacity },
  links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: space.xl },
  link: { minHeight: 44, justifyContent: "center" },
});
