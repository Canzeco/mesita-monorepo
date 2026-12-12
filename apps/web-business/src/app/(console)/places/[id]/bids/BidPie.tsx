// The bid's pie (MESITA-6544, Pato's mockup): one donut of the credit the
// place gives. Green, what it receives now (amount_cents, the guest's whole
// price, MESITA-6768); red, the rest of the credit, the bonus it owes in food
// (bonus_cents). "Credits MX$1,704" in the middle. Hand-written
// SVG, no chart library. Every amount is the server's; the arcs' lengths are
// drawing only. The picture has one label that says all three numbers.

import { bidMoney, pieFractions } from "@/lib/bids";

const R = 42;
const C = 2 * Math.PI * R;

export function BidPie({
  cashCents,
  bonusCents,
  creditCents,
  currency,
  label,
  size = 168,
}: {
  cashCents: number;
  bonusCents: number;
  creditCents: number;
  currency: string;
  /** The accessible sentence: "Credits MX$1,704: MX$1,000 you receive now…". */
  label: string;
  size?: number;
}) {
  const { cash } = pieFractions(cashCents, creditCents);
  const green = cash * C;
  return (
    <figure className="m-0 grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={label} className="col-start-1 row-start-1 -rotate-90">
        <circle cx="50" cy="50" r={R} fill="none" strokeWidth="12" className="stroke-status-red-foreground" />
        {bonusCents > 0 || cashCents > 0 ? (
          <circle
            cx="50"
            cy="50"
            r={R}
            fill="none"
            strokeWidth="12"
            strokeDasharray={`${green} ${C - green}`}
            className="stroke-status-green-foreground"
          />
        ) : null}
      </svg>
      <figcaption aria-hidden className="col-start-1 row-start-1 flex flex-col items-center leading-tight">
        <span className="text-muted-foreground text-xs">Credits</span>
        <span className="font-display text-lg font-semibold tabular-nums">{bidMoney(creditCents, currency)}</span>
      </figcaption>
    </figure>
  );
}
