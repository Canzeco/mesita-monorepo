"use client";

import { moneyLabel } from "@mesita/place-profile/lib/money";
import { visitCancelGuestSentence, visitCancelReason } from "@mesita/place-profile/lib/ticket-catalog";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { BillAnswer } from "@/lib/api";
import { asked, type Bill, isEnded, isLive, maybePaid, timeLeft } from "@/lib/bill";
import { Credits } from "../Credits";
import { usePay } from "./usePay";

// Pay Bill at one place, in the browser (docs/rewards/pay-page.md): the QR, the
// waiter's bill, then credits or the table, as on the phone. Every amount and
// every state is the server's.

/** An answer that did not land, for the bill and version it was given to. */
type Trouble = { key: string; kind: "lost" | "changed" | "refused" };

export function PayPage({ placeId, placeName }: { placeId: string; placeName: string }) {
  const { t, i18n } = useTranslation();
  const pay = usePay(placeId);
  const { bill } = pay;
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [creditsOff, setCreditsOff] = useState<string | null>(null);
  const [table, setTable] = useState<{ key: string; on: boolean } | null>(null);
  const [asking, setAsking] = useState<"not_mine" | "cancel" | null>(null);

  const key = bill ? `${bill.id}.${bill.version}` : "";
  const using = bill !== null && creditsOff !== bill.id;
  const money = (cents: number) => moneyLabel(cents, bill?.currency ?? "MXN");

  async function answer(b: Bill, a: BillAnswer) {
    setBusy(true);
    setTrouble(null);
    const r = await pay.answer(b.id, a);
    setBusy(false);
    setAsking(null);
    if (!r.ok) setTrouble({ key: b.id, kind: r.lost ? "lost" : r.code === "quote_changed" ? "changed" : "refused" });
  }
  async function again() {
    setBusy(true);
    setTrouble(null);
    setTable(null);
    pay.payingAtTable(false);
    await pay.startOver();
    setBusy(false);
  }

  const said = trouble && bill && trouble.key === bill.id ? trouble.kind : null;
  const lost = pay.fails >= 2;
  const held = bill?.state === "accepted" || bill?.state === "confirming" || said === "lost";
  const notice = lost ? t(held ? "pay.offlineHeld" : "pay.offline") : isLive(bill) && said ? t(`pay.${said}`) : null;

  let body: React.ReactNode;
  if (isEnded(bill)) {
    const reason = visitCancelReason({ status: bill.state, ended_by: bill.ended_by, left_by: bill.left_by, not_mine: bill.not_mine, cancel_reason: bill.cancel_reason });
    body = (
      <>
        <h2>{t("pay.ended")}</h2>
        <p role="alert">{visitCancelGuestSentence(reason, bill.state, i18n.language)}</p>
        {maybePaid(bill) && <p className="strong">{t("pay.alreadyPaid")}</p>}
        <Go busy={busy} onClick={again}>{t("pay.newQr")}</Go>
      </>
    );
  } else if (bill?.state === "paid") {
    const credit = bill.quote?.credit_cents ?? 0;
    const outside = bill.quote?.outside_cents ?? 0;
    body = (
      <>
        <Amount title={t("pay.paid")} amount={money((bill.bill_cents ?? 0) + bill.tip_cents)} />
        <dl className="lines">
          <Line label={t("pay.bill")} value={money(bill.bill_cents ?? 0)} />
          <Line label={t("pay.tip")} value={money(bill.tip_cents)} />
          {credit > 0 && <Line label={t("pay.credits")} value={money(credit)} />}
          {outside > 0 && <Line label={t(bill.tender === "card" ? "pay.card" : "pay.atTable")} value={money(outside)} />}
        </dl>
        <Link className="go" href={`/${placeId}`}>{t("pay.done")}</Link>
      </>
    );
  } else if (bill?.state === "declined") {
    body = <Amount title={t("pay.askedFix")} line={t("pay.fixing")} />;
  } else if (bill?.state === "accepted") {
    body = <Amount title={t("pay.youPaid")} amount={money(bill.quote?.outside_cents ?? 0)} line={t("pay.waitingWaiter")} />;
  } else if (bill?.state === "confirming") {
    body = <Amount title={t("pay.checkingTitle")} amount={money(bill.quote?.outside_cents ?? 0)} line={t(bill.checking ? "pay.checking" : "pay.confirming")} />;
  } else if (bill?.state === "sent" && (lost || said === "lost")) {
    // No fresh read, or an answer nobody heard: no amount to pay, no button.
    body = <Go second busy={busy} onClick={async () => { setBusy(true); if (await pay.read()) setTrouble(null); setBusy(false); }}>{t("button.refresh")}</Go>;
  } else if (bill?.state === "sent" && bill.quote) {
    const owes = asked(bill, using);
    const accept = () => answer(bill, { action: "accept", version: bill.version, use_credits: using });
    const atTable = owes.outside > 0 && (table?.key === key ? table.on : bill.not_received);
    body = atTable ? (
      <>
        <Amount title={t(bill.not_received ? "pay.notReceived" : "pay.payWaiter")} amount={money(owes.outside)} line={t(bill.not_received ? "pay.payAgain" : "pay.cashOrTerminal")} />
        <Go busy={busy} onClick={accept}>{t("pay.iPaid")}</Go>
        <button type="button" className="text" disabled={busy} onClick={() => { setTable({ key, on: false }); pay.payingAtTable(false); }}>{t("pay.back")}</button>
      </>
    ) : (
      <>
        <dl className="lines">
          <Line label={t("pay.bill")} value={money(bill.bill_cents ?? 0)} />
          {bill.tip_cents > 0 && <Line label={t("pay.tip")} value={money(bill.tip_cents)} />}
          {bill.quote.credit_cents > 0 && (
            <div>
              <dt>
                <label className="use">
                  <input type="checkbox" role="switch" checked={using} disabled={busy} onChange={() => setCreditsOff(using ? bill.id : null)} />
                  {t("pay.useCredits")}
                </label>
              </dt>
              <dd>{owes.credit > 0 ? `−${money(owes.credit)}` : money(0)}</dd>
            </div>
          )}
          <div className="total">
            <dt>{t("pay.youPay")}</dt>
            <dd aria-live="polite">{money(owes.outside)}</dd>
          </div>
        </dl>
        {owes.outside === 0 ? (
          <Go busy={busy} onClick={accept}>{t("pay.withCredits", { amount: money(owes.credit) })}</Go>
        ) : (
          <Go busy={busy} onClick={() => { setTable({ key, on: true }); pay.payingAtTable(true); }}>{t("pay.payAtTable", { amount: money(owes.outside) })}</Go>
        )}
        {asking === "not_mine" ? (
          <Ask text={t("pay.notMineBody", { amount: money((bill.bill_cents ?? 0) + bill.tip_cents), place: placeName })} go={t("pay.notMine")} keep={t("pay.notMineKeep")} busy={busy} onGo={() => answer(bill, { action: "not_mine" })} onKeep={() => setAsking(null)} />
        ) : (
          <div className="row">
            <button type="button" className="text" disabled={busy} onClick={() => answer(bill, { action: "decline", version: bill.version })}>{t("pay.wrongAmount")}</button>
            <button type="button" className="text" disabled={busy} onClick={() => setAsking("not_mine")}>{t("pay.notMine")}</button>
          </div>
        )}
      </>
    );
  } else if (bill?.state === "open") {
    body = <Amount title={t("pay.typing")} line={t("pay.typingLine")} />;
  } else if (pay.off) {
    body = <p>{t("pay.off")}</p>;
  } else if (pay.stale) {
    body = <Go busy={busy} onClick={again}>{t("pay.newQr")}</Go>;
  } else {
    body = (
      <>
        <p className="strong">{t("pay.show")}</p>
        <div className="qr big">
          {pay.code ? <QRCodeSVG value={pay.code.url} size={260} level="M" fgColor="#1a0708" bgColor="#ffffff" role="img" aria-label={t("pay.qr", { place: placeName })} title={undefined} /> : <span className="bone" role="status" aria-label={t("pay.loading")} />}
        </div>
        {pay.limited && <p className="error" role="alert">{t("pay.limited")}</p>}
        <Credits placeId={placeId} />
      </>
    );
  }

  return (
    <main className="card">
      <h1>{t("pay.title")}</h1>
      <p className="sub soft">{placeName}</p>
      {isLive(bill) && bill.state !== "confirming" && <Clock key={bill.id} deadlineAt={bill.deadline_at} skew={pay.skew} />}
      {notice && <p className="news plain" role="alert">{notice}</p>}
      {body}
      {bill && isLive(bill) && bill.state !== "confirming" && asking !== "not_mine" && said !== "lost" &&
        (asking === "cancel" ? (
          <Ask text={t("pay.cancelBody")} go={t("pay.cancel")} keep={t("pay.cancelKeep")} busy={busy} onGo={() => answer(bill, { action: "cancel" })} onKeep={() => setAsking(null)} />
        ) : (
          <button type="button" className="text" disabled={busy} onClick={() => setAsking("cancel")}>{t("pay.cancel")}</button>
        ))}
      {bill?.test_mode && <p className="foot">{t("pay.test")}</p>}
      {!isLive(bill) && bill?.state !== "paid" && <Link className="text link" href={`/${placeId}`}>{t("pay.toCard")}</Link>}
    </main>
  );
}

function Go({ children, busy, second, onClick }: { children: React.ReactNode; busy: boolean; second?: boolean; onClick: () => unknown }) {
  return <button type="button" className={second ? "go second" : "go"} disabled={busy} onClick={() => void onClick()}>{children}</button>;
}

function Line({ label, value }: { label: string; value: string }) {
  return <div><dt>{label}</dt><dd>{value}</dd></div>;
}

function Amount({ title, amount, line }: { title: string; amount?: string; line?: string }) {
  return (
    <div className="stack" role="status">
      <h2>{title}</h2>
      {amount && <p className="amount">{amount}</p>}
      {line && <p className="soft">{line}</p>}
    </div>
  );
}

function Ask({ text, go, keep, busy, onGo, onKeep }: { text: string; go: string; keep: string; busy: boolean; onGo: () => unknown; onKeep: () => void }) {
  return (
    <div className="ask" role="group">
      <p>{text}</p>
      <Go second busy={busy} onClick={onGo}>{go}</Go>
      <button type="button" className="text" disabled={busy} onClick={onKeep}>{keep}</button>
    </div>
  );
}

/** The bill's ten minutes, by the server's clock. */
function Clock({ deadlineAt, skew }: { deadlineAt: string; skew: number }) {
  const { t } = useTranslation();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const left = timeLeft(deadlineAt, skew, now);
  return left && <p className="foot" role="timer">{t("pay.left", { time: left })}</p>;
}
