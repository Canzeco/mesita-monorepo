"use client";

// Payments › Switches (MESITA-6713, Pato 2026-12-11 on the design canvas,
// board V5): one table, Payment · Explanation · Mesita fee · On. Settings
// only, never money totals (those are ./Analytics; Pato: "swtiches and
// analytcs are not the sfucking same"). Rows, in this order:
//   Bill             black tile   `pay_cards`: the bill by card in the app
//   Voucher - Small  green tile   `voucher_200`
//   Voucher - Big    green tile   `voucher_5000` (one icon for both vouchers)
//   Bid              blue tile    `bids`, only with the bids flag
// Each explanation is one paragraph. The Mesita fee is the server's
// (`fee_rates`), never typed here. The same table, every switch locked, ends
// the not-onboarded steps (./OnboardingView). Presentational: the owner of the
// state passes each row's switch.

import { LockSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { Switch } from "@/components/ui/config";
import { bpsPct } from "@/lib/credit-lines";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

export type PaymentKind = "bill" | "voucher" | "bid";

/** The tile behind each payment's mark (Pato: "Bill (black) · Voucher (green) · Bid (blue)"). */
const TILE: Record<PaymentKind, string> = {
  bill: "bg-[#151515]",
  voucher: "bg-[#17683a]",
  bid: "bg-[#1d4ed8]",
};

/** Abstract marks, one per kind (Pato: "more abstract, and use same icon for vouchers"). */
function Mark({ kind }: { kind: PaymentKind }) {
  return (
    <span aria-hidden className={cn("grid size-10 shrink-0 place-items-center rounded-xl text-white", TILE[kind])}>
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
  /** A voucher's bonus, e.g. "+10%". */
  bonus?: string | null;
  explanation: string;
  /** Mesita's fee in basis points; null when the server sent none. */
  feeBps: number | null;
  on: boolean;
  /** The switch can't be pressed (saving, locked by a step, not the owner). */
  locked: boolean;
  /** Shown instead of the switch while it saves. */
  saving?: boolean;
  onToggle?: () => void;
};

const TH = "text-muted-foreground px-4 py-3 text-xs font-semibold first:pl-5 last:pr-5 sm:first:pl-6 sm:last:pr-6";
const TD = "px-4 py-4 align-middle first:pl-5 last:pr-5 sm:first:pl-6 sm:last:pr-6";

export function SwitchesTable({ rows, preview = false }: { rows: SwitchRow[]; /** Every switch locked, a lock in its knob (before onboarding). */ preview?: boolean }) {
  const t = useT();
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[680px] text-sm" data-payments-switches>
        <thead className="bg-muted/40">
          <tr>
            <th scope="col" className={cn(TH, "w-[27%] text-left")}>{t("offers.colPayment")}</th>
            <th scope="col" className={cn(TH, "w-[47%] text-left")}>{t("offers.colExplanation")}</th>
            <th scope="col" className={cn(TH, "w-[14%] text-right")}>{t("offers.colFee")}</th>
            <th scope="col" className={cn(TH, "w-[12%] text-right")}>{t("offers.colOn")}</th>
          </tr>
        </thead>
        <tbody className="divide-border divide-y">
          {rows.map((r) => (
            <tr key={r.key} data-place-state={r.key}>
              <th scope="row" className={cn(TD, "text-left font-semibold")}>
                <span className="flex items-center gap-3">
                  <Mark kind={r.kind} />
                  <span className="min-w-0 text-base">
                    {r.name}
                    {r.bonus ? (
                      <span className="bg-status-green text-status-green-foreground ml-1.5 inline-block rounded-full px-2 py-0.5 align-[1px] text-xs font-bold">{r.bonus}</span>
                    ) : null}
                  </span>
                </span>
              </th>
              <td className={cn(TD, "text-muted-foreground leading-snug text-pretty")}>{r.explanation}</td>
              <td className={cn(TD, "text-right")}>
                {r.feeBps === null ? (
                  "—"
                ) : r.feeBps === 0 ? (
                  <span className="bg-status-green text-status-green-foreground rounded-full px-3 py-1 text-xs font-bold whitespace-nowrap">{t("offers.feeFree")}</span>
                ) : (
                  <span className="bg-muted rounded-full px-3 py-1 text-xs font-bold whitespace-nowrap tabular-nums">{bpsPct(r.feeBps)}</span>
                )}
              </td>
              <td className={cn(TD, "text-right")}>
                <span className="inline-flex items-center justify-end gap-2" aria-live="polite">
                  {r.saving ? <span className="text-muted-foreground text-xs">{t("offers.saving")}</span> : null}
                  {preview ? (
                    <span
                      role="img"
                      aria-label={`${r.name}: ${t("offers.lockedUntil")}`}
                      className="bg-foreground/10 relative inline-flex h-7 w-12 shrink-0 items-center rounded-full"
                    >
                      <span className="bg-card text-muted-foreground absolute left-0.5 grid size-6 place-items-center rounded-full">
                        <LockSimpleIcon size={12} weight="bold" aria-hidden />
                      </span>
                    </span>
                  ) : (
                    <Switch on={r.on} pending={r.locked} onClick={() => r.onToggle?.()} label={`${r.name}: ${r.on ? "on" : "off"}`} />
                  )}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The four rows' fixed parts, shared by the management view and the steps. */
export const PAYMENT_NAMES = { bill: "Bill", small: "Voucher - Small", medium: "Voucher - Medium", big: "Voucher - Big", bid: "Bid" } as const;
