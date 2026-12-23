// The bid's pie (MESITA-6544, Pato's mockup): one donut of the credit the
// place gives. Green, the cash it gets now (place_cents); red, the rest of
// the credit (give_cents). "Credits MX$1,704" in the middle. Hand-written
// SVG, no chart library. Every amount is the server's; the arcs' lengths are
// drawing only. The picture has one label that says all three numbers.

import { bidMoney, pieFractions } from "@/lib/bids";
import { word } from "@/i18n/word";

const R = 42;
const C = 2 * Math.PI * R;

export function BidPie({
  placeCents,
  giveCents,
  creditCents,
  currency,
  label,
  size = 168,
}: {
  placeCents: number;
  giveCents: number;
  creditCents: number;
  currency: string;
  /** The accessible sentence: "Credits MX$1,704: MX$950 you get…". */
  label: string;
  size?: number;
}) {
  const { cash } = pieFractions(placeCents, creditCents);
  const green = cash * C;
  return (
    <figure className="m-0 grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={label} className="col-start-1 row-start-1 -rotate-90">
        <circle cx="50" cy="50" r={R} fill="none" strokeWidth="12" className="stroke-status-red-foreground" />
        {giveCents > 0 || placeCents > 0 ? (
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
        <span className="text-muted-foreground text-ds-caption-1">{word("bids.label.credits")}</span>
        <span className="font-display text-ds-body font-semibold tabular-nums">{bidMoney(creditCents, currency)}</span>
      </figcaption>
    </figure>
  );
}
