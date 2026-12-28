"use client";

// Sell › What guests can buy (MESITA-6713, Pato 2026-12-11 on the design
// canvas, board V5; MESITA-7557 the Sell design): one table, Product · The
// guest · Mesita fee · On. A row may show a pill in place of its switch
// (`status`: Pay Bill's Always on, Bid Credits' Coming soon), a Paused pill
// beside it (a voucher On that is not selling), and a second line (`note`). Settings
// only, never money totals (those are ./Analytics; Pato: "swtiches and
// analytcs are not the sfucking same"). Rows, in this order:
//   Pay Bill         black tile   `cash_payments`: credits, the rest outside Mesita
//   Small Voucher    green tile   `voucher_200`
//   Medium Voucher   green tile   `voucher_1000`
//   Big Voucher      green tile   `voucher_5000` (one icon for every voucher)
//   Special Small    green tile   `special_small` and `special_big` (MESITA-7726),
//   Special Big                   only when the server sent Special vouchers:
//                                 never a switch, a pill ("12 left", Sold out,
//                                 Paused, Not selling) and no Mesita fee: the
//                                 explanation says Your share and Mesita's share
//   Bid Credits      blue tile    `bids`; Coming soon without the bids flag
// Each explanation is one paragraph. The Mesita fee is the server's
// (`fee_rates`), never typed here. Below md the rows stack (MESITA-6781).
// Presentational: the owner of the state passes each row's switch.

import { LockSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { Switch } from "@/components/ui/config";
import { bpsPct } from "@/lib/credit-lines";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";
import { word } from "@/i18n/word";

type PaymentKind = "bill" | "voucher" | "bid";

/** The tile behind each payment's mark (Pato: "Bill (black) · Voucher (green) · Bid (blue)"). */
const TILE: Record<PaymentKind, string> = {
  bill: "bg-ds-ink",
  voucher: "bg-ds-buy-credits-ink",
  bid: "bg-ds-bid-credits",
};

/** Abstract marks, one per kind (Pato: "more abstract, and use same icon for vouchers"). */
function Mark({ kind }: { kind: PaymentKind }) {
  return (
    <span aria-hidden className={cn("grid size-10 shrink-0 place-items-center rounded-xl text-ds-on-dark", TILE[kind])}>
      {kind === "bill" ? (
        <svg viewBox="4 5 16 14" className="size-[22px]" fill="currentColor">
          <rect x="5" y="7" width="14" height="3.4" rx="1.7" />
          <rect x="5" y="13.6" width="9" height="3.4" rx="1.7" />
        </svg>
      ) : kind === "voucher" ? (
        <svg viewBox="3 5 18.5 14" className="size-[22px]" fill="none">
          <circle cx="9.5" cy="12" r="5.5" fill="currentColor" />
          <circle cx="15" cy="12" r="5.5" stroke="currentColor" strokeWidth="2" />
        </svg>
      ) : (
        <svg viewBox="4.5 4.5 15 16" className="size-[22px]" fill="none">
          <path d="M6 12.5l6-6 6 6M6 18.5l6-6 6 6" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </span>
  );
}

export type SwitchRow = {
  key: string;
  kind: PaymentKind;
  /** The product name, English everywhere (MESITA-5825). */
  name: string;
  /** A voucher's bonus, e.g. "+5%". */
  bonus?: string | null;
  explanation: string;
  /** A second, quieter line under the explanation. */
  note?: string | null;
  /** A pill drawn in place of the switch: `always` (grey, a padlock), `soon`
   *  (blue), and a Special row's (MESITA-7726): `stock` (green, "12 left"),
   *  `paused` (amber) or `stopped` (grey, no padlock). */
  status?: { label: string; tone: "always" | "soon" | "stock" | "paused" | "stopped" } | null;
  /** MESITA-7726: a Special row has no Mesita fee (its explanation names the
   *  two shares): the fee cell is a dash and the stacked fee line is not drawn. */
  noFee?: boolean;
  /** A voucher that is On but not selling: a Paused pill beside the switch. */
  paused?: boolean;
  /** Mesita's fee in basis points; null when the server sent none. */
  feeBps: number | null;
  on: boolean;
  /** The switch can't be pressed (saving, locked by a step, not the owner). */
  locked: boolean;
  /** Shown instead of the switch while it saves. */
  saving?: boolean;
  onToggle?: () => void;
};

const TH = "px-3 py-3 text-ds-footnote font-medium first:pl-6 last:pr-6";
const TD = "px-3 py-5 align-middle first:pl-6 last:pr-6";

export function SwitchesTable({ rows }: { rows: SwitchRow[] }) {
  const t = useT();
  const name = (r: SwitchRow) => (
    <span className="flex min-w-0 items-center gap-3">
      <Mark kind={r.kind} />
      <span className="min-w-0 text-ds-callout font-semibold">
        {r.name}
        {r.bonus ? (
          <span className="bg-status-green text-status-green-foreground ml-2 inline-block rounded-full px-2 py-0.5 align-[1px] text-ds-caption-1 font-bold">{r.bonus}</span>
        ) : null}
      </span>
    </span>
  );
  const STATUS_TONE: Record<NonNullable<SwitchRow["status"]>["tone"], string> = {
    always: "bg-muted text-muted-foreground",
    soon: "bg-status-blue text-status-blue-foreground",
    stock: "bg-status-green text-status-green-foreground",
    paused: "bg-status-amber text-status-amber-foreground",
    stopped: "bg-muted text-muted-foreground",
  };
  const fee = (r: SwitchRow) =>
    r.noFee || r.feeBps === null ? (
      "—"
    ) : r.feeBps === 0 ? (
      <span className="bg-status-green text-status-green-foreground rounded-full px-3 py-1 text-ds-caption-1 font-bold whitespace-nowrap">{t("offers.feeFree")}</span>
    ) : (
      <span className="bg-muted rounded-full px-3 py-1 text-ds-caption-1 font-bold whitespace-nowrap tabular-nums">{bpsPct(r.feeBps)}</span>
    );
  const pill = "inline-flex h-[30px] items-center gap-2 rounded-full px-3 text-ds-caption-1 font-semibold whitespace-nowrap";
  const control = (r: SwitchRow) =>
    r.status ? (
      <span className={cn(pill, "tabular-nums", STATUS_TONE[r.status.tone])} data-row-status={r.status.tone}>
        {r.status.tone === "always" ? <LockSimpleIcon size={12} weight="bold" aria-hidden /> : null}
        {r.status.label}
      </span>
    ) : (
      <span className="inline-flex shrink-0 items-center justify-end gap-2" aria-live="polite">
        {r.saving ? <span className="text-muted-foreground text-ds-caption-1">{t("offers.saving")}</span> : null}
        {r.paused && !r.saving ? <span className={cn(pill, "bg-status-amber text-status-amber-foreground")}>{t("offers.paused")}</span> : null}
        <Switch on={r.on} pending={r.locked} onClick={() => r.onToggle?.()} label={`${r.name}: ${r.on ? "on" : "off"}`} />
      </span>
    );
  const explain = (r: SwitchRow) => (
    <>
      {r.explanation}
      {r.note ? <span className="text-muted-foreground mt-1 block text-ds-footnote">{r.note}</span> : null}
    </>
  );
  return (
    <>
      {/* Below md: one stacked row per payment, nothing scrolls sideways. */}
      <ul className="divide-hairline divide-y md:hidden">
        {rows.map((r) => (
          <li key={r.key} className="flex flex-col gap-3 px-4 py-4 text-ds-subhead sm:px-6">
            <div className="flex items-center justify-between gap-4">
              {name(r)}
              {control(r)}
            </div>
            <p className="text-muted-foreground leading-snug text-pretty">{explain(r)}</p>
            {r.noFee ? null : (
              <p className="text-muted-foreground flex items-center justify-between gap-4">
                {t("offers.colFee")}
                <span className="text-foreground">{fee(r)}</span>
              </p>
            )}
          </li>
        ))}
      </ul>
      <table className="hidden w-full border-collapse text-ds-subhead md:table" data-payments-switches>
        <thead className="bg-thead text-muted-foreground">
          <tr>
            <th scope="col" className={cn(TH, "w-[26%] text-left")}>{t("offers.colPayment")}</th>
            <th scope="col" className={cn(TH, "w-[44%] text-left")}>{t("offers.colExplanation")}</th>
            <th scope="col" className={cn(TH, "w-[12%] text-right")}>{t("offers.colFee")}</th>
            <th scope="col" className={cn(TH, "w-[18%] text-right")}>{t("offers.colOn")}</th>
          </tr>
        </thead>
        <tbody className="divide-hairline border-hairline divide-y border-t">
          {rows.map((r) => (
            <tr key={r.key} data-place-state={r.key}>
              <th scope="row" className={cn(TD, "text-left")}>{name(r)}</th>
              <td className={cn(TD, "text-muted-foreground leading-snug text-pretty")}>{explain(r)}</td>
              <td className={cn(TD, "text-right")}>{fee(r)}</td>
              <td className={cn(TD, "text-right")}>{control(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/** The four rows' fixed parts, shared by the management view and the steps. */
export const PAYMENT_NAMES = { get bill() { return word("commerce.label.bill"); }, get small() { return word("commerce.label.voucherSmall"); }, get medium() { return word("commerce.label.voucherMedium"); }, get big() { return word("commerce.label.voucherBig"); }, get bid() { return word("commerce.label.bid"); } } as const;
