"use client";

import { useEffect, useRef, useState } from "react";
import { amountText, moneyLabel, moneyParts, readAmount } from "@mesita/place-profile/lib/money";
import type { TFunction } from "i18next";
import { amountParts, type Key, percentTip, pressAmount, tipFor } from "@/lib/waiter-pad";
import type { BillDraft } from "@/lib/bill-api";
import { EN_T } from "@/i18n/config";
import { useT } from "@/i18n/I18nProvider";
import { DeleteIcon } from "./icons";

// THE WAITER'S ONE PAGE TO TYPE: the bill and its tip together, on keys drawn
// in the page. The keys type the bill; 10 · 15 · 20% pick a tip that follows
// it; Other moves the keys to the tip. Nothing picked is no tip, and the tip
// is never picked for the guest. The scan of the guest's QR opens it.
//
// WORDS: every explanation reads from the catalogs in the waiter's language
// (src/i18n); the buttons stay English in every language.

const KEYS: Key[] = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "back"];
const TIP_PCTS = [10, 15, 20] as const;

/** Every bill screen's top: the place, whose bill it is, the ticket's clock
 *  and its ✕. A first name is all the waiter reads of the guest. */
export function WaiterHeader({ place, name, timer, cancel, onBack, busy }: { place: string; name: string | null; timer?: React.ReactNode; cancel?: React.ReactNode; onBack?: () => void; busy?: boolean }) {
  const t = useT();
  return (
    <header className="wp-head">
      {onBack ? (
        <button type="button" className="wp-back" aria-label="Back" disabled={busy} onClick={onBack}>
          ‹
        </button>
      ) : null}
      <div className="wp-who">
        <span>Mesita Service · {place}</span>
        <b>{t("bill.title", { name: name ?? t("common.guest") })}</b>
      </div>
      {timer}
      {cancel}
    </header>
  );
}

function Keypad({ onKey, dot, onEnter }: { onKey: (k: Key) => void; dot?: boolean; onEnter: () => void }) {
  // A hardware keyboard types too. A focused button keeps its own Enter.
  const latest = useRef({ onKey, onEnter });
  useEffect(() => {
    latest.current = { onKey, onEnter };
  });
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // A dialog over the page (the ✕'s confirm, Why) takes the keys.
      if (document.querySelector('[aria-modal="true"]')) return;
      if (/^\d$/.test(e.key)) latest.current.onKey(e.key as Key);
      else if (e.key === "." && dot) latest.current.onKey(".");
      else if (e.key === "Backspace") latest.current.onKey("back");
      else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) latest.current.onEnter();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [dot]);
  return (
    <div className="wp-pad">
      {KEYS.map((k) =>
        k === "." && !dot ? (
          <span key={k} />
        ) : (
          <button key={k} type="button" className="wp-key" aria-label={k === "back" ? "Delete" : k === "." ? "Decimal point" : k} onClick={() => onKey(k)}>
            {k === "back" ? <DeleteIcon className="pay-icon" /> : k}
          </button>
        ),
      )}
    </div>
  );
}

/** The prefix the typed amount reads with: "MX$", "US$", "CA$", "€", the one
 *  money format's own, so the big amount and the line under it never
 *  disagree. No currency, no prefix: a guessed "$" reads as pesos in Mexico
 *  and as dollars everywhere else. */
function amountPrefix(currency: string | null): string {
  if (!currency) return "";
  // The one format's own mark; a code with none reads by name.
  const p = moneyParts(0, currency);
  return (p.prefix || p.suffix).trim();
}

function Amount({ text, label, currency }: { text: string; label: string; currency: string | null }) {
  const { typed, ghost } = amountParts(text);
  const prefix = amountPrefix(currency);
  return (
    <div className="wp-amount" role="status" aria-label={`${label} ${text || "0"}${currency ? ` ${currency.toUpperCase()}` : ""}`}>
      <span aria-hidden>
        {prefix ? <span className={text === "" ? "wp-cur wp-ghost" : "wp-cur"}>{prefix}</span> : null}
        {typed}
        <span className="wp-ghost">{ghost}</span>
      </span>
    </div>
  );
}

const Alert = ({ text }: { text: string | null }) =>
  text ? (
    <p className="proof-status warn" role="alert">
      {text}
    </p>
  ) : null;

/** THE MONEY THE PAGE PRINTS beside the typed amount, in the bill's own
 *  currency. No currency, no amounts: a guessed one reads US$ at a place that
 *  charges pesos. The words are the waiter's language; the amounts are the
 *  one format in every language (MX$1,150). */
export function entryMoney(currency: string | null, billCents: number, tipCents: number, t: TFunction = EN_T): { tip: string; bill: string; total: string } | null {
  if (!currency) return null;
  const m = (c: number) => moneyLabel(c, currency);
  return {
    tip: tipCents > 0 ? t("entry.plusTip", { tip: m(tipCents) }) : t("entry.noTip"),
    bill: t("entry.onBill", { bill: m(billCents) }),
    total: m(billCents + tipCents),
  };
}

type BillEntryProps = {
  /** The bill's currency (ISO 4217, any case), from the server's bill. Null
   *  while the caller has not read it: then no amount is printed. */
  currency: string | null;
  /** Cents to start from, on an edit or a reload. `pct` is the percent the
   *  tip was picked with: without it the tip comes back as typed. */
  start?: BillDraft;
  busy: boolean;
  error: string | null;
  /** The page's header, then what stands under it: the test band, or why the
   *  bill is typed again. */
  header: React.ReactNode;
  top?: React.ReactNode;
  /** Every key, for the guest's screen and the tab's draft. */
  onTyping?: (billCents: number, tipCents: number, step: "bill" | "tip", pct: number | null) => void;
  onSend: (billCents: number, tipCents: number) => void;
};

export function BillEntry({ currency, start, busy, error, header, top, onTyping, onSend }: BillEntryProps) {
  const t = useT();
  const [bill, setBill] = useState(start?.bill ? amountText(start.bill) : "");
  // A tip is a picked percent, which follows the bill, or typed. On an edit it
  // is a percent only when it was picked as one: a typed tip that happens to
  // equal 10/15/20% stays the amount the guest agreed to.
  const [picked, setPicked] = useState<number | null>(() =>
    start?.tip ? (TIP_PCTS.find((p) => p === start.pct && percentTip(start.bill, p) === start.tip) ?? null) : null,
  );
  const [typed, setTyped] = useState(start?.tip && picked === null ? amountText(start.tip) : "");
  // OTHER: the keys type the tip.
  const [other, setOther] = useState(false);
  const billCents = readAmount(bill);
  const tipCents = tipFor(billCents, picked, typed);
  const money = entryMoney(currency, billCents ?? 0, tipCents, t);
  const ready = !busy && billCents !== null;

  useEffect(() => {
    onTyping?.(billCents ?? 0, tipCents, other ? "tip" : "bill", picked);
  }, [onTyping, billCents, tipCents, other, picked]);

  const go = () => {
    if (ready && billCents !== null) onSend(billCents, tipCents);
  };

  return (
    <main className="wp" data-bill="type" data-keys={other ? "tip" : "bill"}>
      {header}
      {top}
      <div className="wp-body">
        {other ? (
          <>
            <Amount text={typed} label={t("ticket.tip")} currency={currency} />
            <button type="button" className="wp-swap" onClick={() => setOther(false)}>
              {money?.bill ?? t("ticket.bill")}
            </button>
          </>
        ) : (
          <>
            <Amount text={bill} label={t("ticket.bill")} currency={currency} />
            {money ? <p className="wp-line">{money.tip}</p> : null}
          </>
        )}
        {billCents !== null && tipCents * 2 > billCents ? (
          <p className="proof-status warn" role="status">
            {t("entry.tipHigh")}
          </p>
        ) : null}
        <Alert text={error} />
      </div>
      <div className="wp-tips" role="group" aria-label={t("ticket.tip")}>
        {TIP_PCTS.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={picked === p}
            onClick={() => {
              setOther(false);
              setTyped("");
              setPicked(picked === p ? null : p);
            }}
          >
            {p}%
          </button>
        ))}
        <button
          type="button"
          aria-pressed={other || (picked === null && tipCents > 0)}
          onClick={() => {
            setOther(!other);
            if (picked !== null) setTyped("");
            setPicked(null);
          }}
        >
          Other
        </button>
      </div>
      <Keypad
        dot
        onKey={(k) => (other ? setTyped((x) => pressAmount(x, k)) : setBill((x) => pressAmount(x, k)))}
        onEnter={go}
      />
      <button type="button" className="wp-go" disabled={!ready} onClick={go}>
        {busy ? "Sending…" : billCents !== null && money ? `Send ${money.total}` : "Send"}
      </button>
    </main>
  );
}
