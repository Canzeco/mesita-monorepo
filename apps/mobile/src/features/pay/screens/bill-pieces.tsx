import type { ComponentRef, ReactNode, RefObject } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import QRCode from "react-native-qrcode-svg";

import { Icon, type IconName } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { useT } from "@/lib/i18n/useT";
import { colors, disabledOpacity, pressedStyle, radius, space } from "@/theme";

import type { PayCode } from "../api";
import type { BillNotice } from "../bill-notice";
import { cardShort } from "../method";
import type { PayChoice, PayPick } from "../pay-choice";
import { hasCredits, type PayPlace } from "../places";
import type { GuestBill } from "../visit";
import { PlacePhoto } from "./photo";

// PAY BILL, DRAWN (MESITA-6786): the pieces of the approved boards. Each one
// draws what it is given; code-screen.tsx holds the bill, the reads and the
// answers.

const minus = (cents: number, currency: string) => `−${moneyLabel(cents, currency)}`;

/** The one notice, read aloud when it changes. */
export function Notice({ notice }: { notice: BillNotice }) {
  const ink = notice.tone === "amber" ? "statusAmberInk" : notice.tone === "red" ? "statusRedInk" : "ink";
  const ground = notice.tone === "amber" ? colors.statusAmber : notice.tone === "red" ? colors.statusRed : colors.paper;
  return (
    <View style={[styles.notice, { backgroundColor: ground }]} accessibilityLiveRegion="polite">
      <Text role="label" tone={ink}>{notice.text}</Text>
    </View>
  );
}

/** A label and its value, on the black box or on white. */
export function Line({ label, value, bold = false, tone = "ink" }: { label: string; value: string; bold?: boolean; tone?: "ink" | "onPayBill" | "pay" }) {
  return (
    <View style={styles.line} accessible accessibilityLabel={`${label}, ${value}`}>
      <Text role={bold ? "payLine" : tone === "ink" ? "body" : "strong"} tone={tone} style={styles.grow}>{label}</Text>
      <Text role={bold ? "payLine" : tone === "ink" ? "body" : "strong"} tone={tone} style={styles.value}>{value}</Text>
    </View>
  );
}

export const tipLabel = (bill: GuestBill, t: ReturnType<typeof useT>) =>
  bill.billCents && bill.tipCents > 0 ? t("pay.code.tipPercent", { percent: Math.round((bill.tipCents * 100) / bill.billCents) }) : t("pay.code.rowTip");

/** The QR the waiter scans. */
export function QrBox({ code, failed, waiting, credits, onRetry }: { code: PayCode | null; failed: boolean; waiting: boolean; credits: string | null; onRetry: () => void }) {
  const t = useT();
  const { width } = useWindowDimensions();
  const size = Math.min(294, width - 96);
  return (
    <View style={[styles.black, styles.centered]}>
      <View>
        <Text role="payTitle" tone="onPayBill" style={styles.center}>{t("pay.code.showWaiter")}</Text>
        {waiting ? <Text role="payLine" tone="onPayBill" style={styles.center}>{t("pay.code.waitingWaiter")}</Text> : credits ? <Text role="payLine" tone="pay" style={styles.center}>{t("pay.bill.creditsHere", { amount: credits })}</Text> : null}
      </View>
      <View style={[styles.qr, { minHeight: size + 32, width: size + 32 }]}>
        {code ? (
          <View accessible accessibilityRole="image" accessibilityLabel="Your Mesita QR">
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
      <Text role="label" tone="onPayBill" style={styles.center}>{t("pay.bill.scanNext")}</Text>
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

/** The waiter's digits as they type them. */
export function TypingBox({ typing, currency }: { typing: { billCents: number; tipCents: number; step: "bill" | "tip" }; currency: string }) {
  const t = useT();
  return (
    <>
      <View style={styles.black}>
        <View style={styles.headRow}>
          <Text role="payLine" tone="onPayBill" style={styles.grow}>{t(typing.step === "bill" ? "pay.code.writingBill" : "pay.code.writingTip")}</Text>
          <View style={styles.live}>
            <View style={styles.liveDot} />
            <Text role="paySmall" tone="onPay">Live</Text>
          </View>
        </View>
        <Text role="payHuge" tone="onPayBill" numberOfLines={1} adjustsFontSizeToFit style={[styles.center, styles.roomy]}>{moneyLabel(typing.billCents + typing.tipCents, currency)}</Text>
        <View style={[styles.total, styles.lines]}>
          <Line tone="onPayBill" label={t("pay.code.rowBill")} value={moneyLabel(typing.billCents, currency)} />
          <Line tone="onPayBill" label={t("pay.code.rowTip")} value={typing.step === "bill" ? "–" : moneyLabel(typing.tipCents, currency)} />
        </View>
      </View>
      <Text role="small" tone="muted" style={styles.center}>{t("pay.code.checkNext")}</Text>
    </>
  );
}

/** The bill, the credits it uses, and what is left to pay: the old "Why?"
 *  is on the page now. */
export function BillLines({ bill }: { bill: GuestBill }) {
  const t = useT();
  const quote = bill.quote;
  if (!quote) return null;
  return (
    <View style={[styles.black, styles.lines]}>
      <Line tone="onPayBill" label={t("pay.code.rowBill")} value={moneyLabel(bill.billCents ?? 0, bill.currency)} />
      {bill.tipCents > 0 ? <Line tone="onPayBill" label={tipLabel(bill, t)} value={moneyLabel(bill.tipCents, bill.currency)} /> : null}
      {quote.creditCents > 0 ? <Line bold tone="pay" label={t("pay.code.yourCredits")} value={minus(quote.creditCents, bill.currency)} /> : null}
      <View style={[styles.total, styles.line, styles.middle]} accessible accessibilityLiveRegion="polite" accessibilityLabel={`${t("pay.bill.youPay")}, ${moneyLabel(quote.outsideCents, bill.currency)}`}>
        <Text role="payTitle" tone="onPayBill" numberOfLines={1}>{t("pay.bill.youPay")}</Text>
        <Text role="payTotal" tone="onPayBill" numberOfLines={1} adjustsFontSizeToFit style={styles.big}>{moneyLabel(quote.outsideCents, bill.currency)}</Text>
      </View>
    </View>
  );
}

/** THE QUESTION (MESITA-6785): the saved card or the table, as payChoice has
 *  it, with each option's own line. */
export function HowToPay({ choice, left, currency, busy, onPick, onChange, onRetry, onAdd }: { choice: PayChoice; left: string | null; currency: string; busy: boolean; onPick: (pick: PayPick) => void; onChange: () => void; onRetry: () => void; onAdd: () => void }) {
  const t = useT();
  const said = choice.message;
  const amount = moneyLabel(choice.cents, currency);
  if (choice.ask === "credits") return <Covered title={t("pay.bill.coversAll")} line={left} />;
  const off = busy || choice.locked;
  const { card } = choice;
  const line = (at: "card" | "table") => (said?.at === at ? <Text role="label" tone="danger" accessibilityLiveRegion="polite">{said.text}</Text> : null);
  const table = t("pay.choice.toWaiter", { amount });
  const covered = choice.tipOnly ? <Covered title={t("pay.bill.coversBill")} line={t("pay.bill.neverTip")} /> : null;
  // Only the table: nothing to choose, so it is said, not asked.
  if (choice.ask === "table") {
    return (
      <>
        {covered}
        <View style={[styles.box, styles.row]}>
          <Icon name="banknote" size={20} strokeWidth={2.25} />
          <View style={styles.grow}>
            <Text role="payLine">{t("pay.choice.cashOrTerminal")}</Text>
            <Text role="small" tone="muted">{table}</Text>
            {line("table")}
          </View>
        </View>
      </>
    );
  }
  const option = (on: boolean, title: string, small: string, at: "card" | "table", onPress: () => void, beside = false) => (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={`${title}. ${said?.at === at ? said.text : small}`}
      accessibilityState={{ checked: on, disabled: off }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [styles.row, beside ? styles.grow : styles.ruled, pressed && pressedStyle]}
    >
      <View style={[styles.ring, on && styles.ringOn]} />
      <View style={styles.grow}>
        <Text role="payLine">{title}</Text>
        {line(at) ?? <Text role="small" tone="muted">{small}</Text>}
      </View>
    </Pressable>
  );
  const link = (label: string, onPress: () => void) => (
    <Pressable accessibilityRole="button" disabled={off} onPress={onPress} style={({ pressed }) => [styles.row, styles.ruled, pressed && pressedStyle]}>
      <Icon name={card?.state === "failed" ? "rotate-cw" : "plus"} size={20} strokeWidth={2.25} />
      <Text role="payLine" style={styles.grow}>{label}</Text>
    </Pressable>
  );
  return (
    <>
      {covered}
      <View style={[styles.box, off && styles.off]} accessibilityRole="radiogroup">
        <Text role="payLine" style={styles.boxTitle}>{t(choice.tipOnly ? "pay.choice.howTip" : "pay.choice.how", { amount })}</Text>
        {card?.state === "ready" ? (
          <View style={[styles.beside, styles.ruled]}>
            {option(choice.chosen?.kind === "card", cardShort(card.card), t("pay.bill.onPhone"), "card", () => onPick({ kind: "card", id: card.card.id }), true)}
            <Pressable accessibilityRole="button" accessibilityLabel={t("bids.card.title")} accessibilityState={{ disabled: off }} disabled={off} onPress={onChange} style={({ pressed }) => [styles.change, pressed && pressedStyle]}>
              <Text role="label" style={styles.underlined}>{t("bids.card.change")}</Text>
            </Pressable>
          </View>
        ) : null}
        {card?.state === "loading" ? (
          <View style={[styles.row, styles.ruled]}>
            <Spinner />
            <Text role="small" tone="muted" style={styles.grow}>{t("pay.choice.cardsLoading")}</Text>
          </View>
        ) : null}
        {option(choice.chosen?.kind === "table", t("pay.choice.cashOrTerminal"), table, "table", () => onPick({ kind: "table" }))}
        {card?.state === "failed" ? link(t("pay.choice.cardsFailed"), onRetry) : null}
        {card?.state === "add" || (card?.state === "ready" && said?.at === "card") ? link(t("pay.choice.addCard"), onAdd) : null}
      </View>
    </>
  );
}

function Covered({ title, line }: { title: string; line: string | null }) {
  return (
    <View style={[styles.box, styles.row, styles.covered]}>
      <Icon name="check" size={20} strokeWidth={2.25} color={colors.onPrepaySoft} />
      <View style={styles.grow}>
        <Text role="payLine" tone="onPrepaySoft">{title}</Text>
        {line ? <Text role="small" tone="onPrepaySoft">{line}</Text> : null}
      </View>
    </View>
  );
}

/** "Wrong amount" and "Not my bill", one under the other. */
export function Links({ links }: { links: { label: string; disabled: boolean; onPress: () => void }[] }) {
  return (
    <View>
      {links.map((link) => (
        <Pressable key={link.label} accessibilityRole="button" accessibilityState={{ disabled: link.disabled }} disabled={link.disabled} onPress={link.onPress} style={({ pressed }) => [styles.link, link.disabled && styles.off, pressed && pressedStyle]}>
          <Text role="label" style={styles.center}>{link.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** One big amount in the black box: what the waiter takes, what is paying. */
export function BigBox({ title, amount, line, busy = false }: { title: string; amount: string | null; line: string | null; busy?: boolean }) {
  return (
    <View style={[styles.black, styles.centered, styles.tight]} accessibilityLiveRegion="polite">
      {busy ? <Spinner onInk /> : null}
      <Text role="payLine" tone="onPayBill" style={styles.center}>{title}</Text>
      {amount ? <Text role="payHuge" tone="onPayBill" numberOfLines={1} adjustsFontSizeToFit style={styles.center}>{amount}</Text> : null}
      {line ? <Text role="label" tone="onPayBill" style={styles.center}>{line}</Text> : null}
    </View>
  );
}

/** Where each side stands: done in green, still to come in amber. */
export function Sides({ rows }: { rows: { done: boolean; title: string; line: string | null }[] }) {
  return (
    <View style={styles.box}>
      {rows.map((row, i) => (
        <View key={row.title} style={[styles.row, i > 0 && styles.ruled]} accessible accessibilityLabel={`${row.title}. ${row.line ?? ""}`}>
          <Round icon={row.done ? "check" : "clock"} ground={row.done ? colors.pay : colors.statusAmber} ink={row.done ? colors.onPay : colors.statusAmberInk} />
          <View style={styles.grow}>
            <Text role="payLine">{row.title}</Text>
            {row.line ? <Text role="small" tone="muted">{row.line}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

function Round({ icon, ground, ink, size = 36 }: { icon: IconName; ground: string; ink: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: ground, alignItems: "center", justifyContent: "center" }}>
      <Icon name={icon} size={size / 2} strokeWidth={size > 40 ? 3 : 2.5} color={ink} />
    </View>
  );
}

/** PAID: the whole amount, how it was paid, the lines, and the credits left
 *  here once a read made after the payment says so. */
export function PaidPage({ bill, card, left }: { bill: GuestBill; card: string | null; left: string | null }) {
  const t = useT();
  const money = (cents: number) => moneyLabel(cents, bill.currency);
  const total = (bill.billCents ?? 0) + bill.tipCents;
  const credits = bill.quote?.creditCents ?? 0;
  const outside = bill.quote?.outsideCents ?? 0;
  const byCard = bill.tender === "card";
  const how = outside <= 0
    ? t("pay.bill.allCredits")
    : credits > 0
      ? t(byCard ? "pay.bill.creditsAndCard" : "pay.bill.creditsAndTable", { credits: money(credits), rest: money(outside) })
      : byCard ? (card ?? t("pay.bill.card")) : t("pay.choice.cashOrTerminal");
  return (
    <>
      <View style={[styles.green, styles.centered, styles.tight]} accessibilityLiveRegion="polite">
        <Round icon="check" size={56} ground={colors.onPay} ink={colors.pay} />
        <Text role="payTotal" tone="onPay" numberOfLines={1} adjustsFontSizeToFit style={styles.center}>{`Paid ${money(total)}`}</Text>
        <Text role="payLine" tone="onPay" style={styles.center}>{how}</Text>
      </View>
      <View style={[styles.box, styles.padded]}>
        <Line label={t("pay.code.rowBill")} value={money(bill.billCents ?? 0)} />
        {bill.tipCents > 0 ? <Line label={tipLabel(bill, t)} value={money(bill.tipCents)} /> : null}
        <View style={[styles.lines, styles.parts]}>
          {credits > 0 ? <Line label={t("pay.code.yourCredits")} value={money(credits)} /> : null}
          {outside > 0 ? <Line label={byCard ? (card ?? t("pay.bill.card")) : t("pay.choice.cashOrTerminal")} value={money(outside)} /> : null}
        </View>
      </View>
      {left !== null ? (
        <View style={[styles.box, styles.padded]}>
          <Line bold label={t("pay.bill.leftHere")} value={left} />
        </View>
      ) : null}
    </>
  );
}

/** CHECKOUT ENDED (MESITA-5780): why, in the catalog's words, what went back
 *  and what the waiter had recorded (Pato, MESITA-5271). */
export function EndedPage({ bill, back, why, heading }: { bill: GuestBill; back: boolean; why: string; heading: RefObject<ComponentRef<typeof View> | null> }) {
  const t = useT();
  const took = bill.tookCents;
  const taken = took !== null && took > 0;
  return (
    <>
      <View style={[styles.red, styles.centered]}>
        <Round icon="x" size={56} ground={colors.statusRedInk} ink={colors.paper} />
        <View ref={heading} accessible accessibilityRole="header">
          <Text role="title" tone="statusRedInk" style={styles.center}>{t("pay.checkoutEnded")}</Text>
        </View>
        <Text role="payLine" tone="statusRedInk" style={styles.center}>{why}</Text>
      </View>
      <View style={[styles.box, styles.padded]}>
        {bill.billCents ? <Line bold label={bill.place.name ?? t("pay.code.rowBill")} value={moneyLabel(bill.billCents + bill.tipCents, bill.currency)} /> : null}
        <Line label={t("pay.code.yourCredits")} value={t(back ? "pay.code.creditsBack" : "pay.code.creditsUnused")} />
        <Line label={t("pay.code.cashOrCard")} value={taken ? t("pay.code.waiterTook", { amount: moneyLabel(took, bill.currency) }) : t("pay.code.nothingRecorded")} />
        {taken ? <Text role="label" tone="danger">{t("pay.code.askBack")}</Text> : null}
      </View>
    </>
  );
}

/** A quiet line under the page: test mode. */
export function FootLine({ children }: { children: ReactNode }) {
  return <Text role="caption" tone="muted" style={styles.center}>{children}</Text>;
}

const styles = StyleSheet.create({
  notice: { borderRadius: radius.sm, paddingHorizontal: space.lg, paddingVertical: space.md },
  black: { borderRadius: radius.sm, padding: space.lg, gap: space.md, backgroundColor: colors.payBill },
  green: { borderRadius: radius.sm, paddingVertical: space.xl, paddingHorizontal: space.lg, backgroundColor: colors.pay },
  red: { borderRadius: radius.sm, paddingVertical: space.xl, paddingHorizontal: space.lg, backgroundColor: colors.statusRed },
  centered: { alignItems: "center", gap: space.lg },
  tight: { gap: space.sm },
  center: { textAlign: "center" },
  box: { borderRadius: radius.sm, backgroundColor: colors.paper, overflow: "hidden" },
  covered: { backgroundColor: colors.payLow },
  boxTitle: { paddingHorizontal: space.lg, paddingVertical: 10 },
  padded: { paddingHorizontal: space.lg, paddingVertical: 14, gap: space.sm },
  row: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  ruled: { borderTopWidth: 1, borderTopColor: colors.page },
  parts: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: space.sm },
  grow: { flex: 1, minWidth: 0 },
  beside: { flexDirection: "row", alignItems: "stretch" },
  change: { minHeight: 44, minWidth: 44, justifyContent: "center", paddingHorizontal: space.lg },
  underlined: { textDecorationLine: "underline" },
  value: { textAlign: "right", flexShrink: 1 },
  line: { flexDirection: "row", justifyContent: "space-between", gap: space.md },
  lines: { gap: space.sm },
  middle: { alignItems: "center" },
  total: { borderTopWidth: 1, borderTopColor: colors.onInkWash, paddingTop: space.md },
  big: { flex: 1, textAlign: "right" },
  roomy: { paddingVertical: space.lg },
  headRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  live: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 28, paddingHorizontal: space.md, borderRadius: radius.full, backgroundColor: colors.pay },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.onPay },
  qr: { alignItems: "center", justifyContent: "center", borderRadius: radius.sm, padding: space.lg, backgroundColor: colors.paper },
  retry: { minHeight: 48, justifyContent: "center", paddingHorizontal: space.xl, borderRadius: radius.full, borderWidth: 1, borderColor: colors.ringRest },
  loading: { alignItems: "center", gap: space.sm },
  ring: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: colors.ringRest },
  ringOn: { borderWidth: 7, borderColor: colors.payBill },
  off: { opacity: disabledOpacity },
  link: { minHeight: 44, justifyContent: "center" },
});
