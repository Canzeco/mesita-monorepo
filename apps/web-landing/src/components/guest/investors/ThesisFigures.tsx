"use client";

import type { ReactNode } from "react";
import { useT } from "@/i18n/useT";

// THE THESIS'S THREE DIAGRAMS (MESITA-7555, Pato 2026-12-20: "write economics
// diagrams to illustrate inefficiency", "its not only the night, its the
// time … divide restaurant in three sections"). Schematic: straight lines, no
// numbers; the hours chart says it is illustrative. Every label is a locale
// string (essay.fig.*).

const F = "guest.apps.investors.essay.fig";
const PLUM = "#191116";
const PINK = "#ff5c97";
const LPINK = "#fde4ee";
const GREY = "#6b6068";
const LINE = "#c9c2c6";
const GREEN = "#1d9e75";
const LGREEN = "#cdefe2";
const BLUE = "#378add";
const LBLUE = "#d6e8fa";

/** The demand line's height at a table count: (120,70) to (640,350). */
const dem = (x: number) => 70 + ((x - 120) * 280) / 520;
const SOLD = 287;
const CAP = 520;
const COST = 300;
const MENU = 160;

function Frame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <figure className="rounded-ds-lg border-ds-separator mt-8 border px-2 pt-4 pb-1 md:px-4">
      <figcaption className="text-ds-ink px-2 text-[15px] font-bold md:text-[16px]">
        {title}
      </figcaption>
      <svg
        viewBox="0 0 680 420"
        className="h-auto w-full"
        role="img"
        aria-label={title}
        fontFamily="inherit"
      >
        {children}
      </svg>
    </figure>
  );
}

/** One menu price over empty, half-full and full hours. */
export function HoursFigure() {
  const t = useT();
  const bars = [
    { k: 1, fill: 25 },
    { k: 2, fill: 60 },
    { k: 3, fill: 100 },
  ];
  return (
    <Frame title={t(`${F}.hoursTitle`)}>
      <rect x="110" y="30" width="12" height="12" rx="2" fill={PLUM} />
      <text x="130" y="41" fontSize="13" fill={PLUM}>
        {t(`${F}.filled`)}
      </text>
      <rect
        x="260"
        y="30"
        width="12"
        height="12"
        rx="2"
        fill={LPINK}
        stroke={PINK}
      />
      <text x="280" y="41" fontSize="13" fill={PLUM}>
        {t(`${F}.emptyKey`)}
      </text>
      <text x="640" y="41" fontSize="12" fill={GREY} textAnchor="end">
        {t(`${F}.illustrative`)}
      </text>
      <line
        x1="100"
        y1="80"
        x2="640"
        y2="80"
        stroke={GREY}
        strokeWidth="1.2"
        strokeDasharray="6 4"
      />
      <text x="92" y="84" fontSize="13" fill={GREY} textAnchor="end">
        {t(`${F}.capacity`)}
      </text>
      <line
        x1="100"
        y1="290"
        x2="640"
        y2="290"
        stroke={PLUM}
        strokeWidth="1.5"
      />
      {bars.map(({ k, fill }, i) => {
        const x = 130 + i * 175;
        const h = (210 * fill) / 100;
        return (
          <g key={k}>
            {fill < 100 && (
              <rect
                x={x}
                y="80"
                width="130"
                height={210 - h - 2}
                fill={LPINK}
                stroke={PINK}
                strokeWidth="0.8"
                strokeDasharray="3 3"
              />
            )}
            <rect x={x} y={290 - h} width="130" height={h} fill={PLUM} />
            <text
              x={x + 65}
              y="312"
              fontSize="14"
              fontWeight="700"
              fill={PLUM}
              textAnchor="middle"
            >
              {t(`${F}.h${k}`)}
            </text>
            <text
              x={x + 65}
              y="330"
              fontSize="12"
              fill={GREY}
              textAnchor="middle"
            >
              {t(`${F}.e${k}`)}
            </text>
          </g>
        );
      })}
      <text x="130" y="366" fontSize="13" fontWeight="700" fill={PINK}>
        {t(`${F}.menu`)}
      </text>
      <line
        x1="130"
        y1="378"
        x2="610"
        y2="378"
        stroke={PINK}
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <text x="610" y="366" fontSize="13" fill={GREY} textAnchor="end">
        {t(`${F}.same`)}
      </text>
    </Frame>
  );
}

function Axes({
  capFrom,
  children,
  under,
}: {
  capFrom: number;
  children: ReactNode;
  under: ReactNode;
}) {
  const t = useT();
  return (
    <>
      <line
        x1="120"
        y1="40"
        x2="120"
        y2="360"
        stroke={PLUM}
        strokeWidth="1.5"
      />
      <line
        x1="120"
        y1="360"
        x2="650"
        y2="360"
        stroke={PLUM}
        strokeWidth="1.5"
      />
      <text x="120" y="28" fontSize="13" fill={GREY} textAnchor="middle">
        {t(`${F}.price`)}
      </text>
      <text x="650" y="402" fontSize="13" fill={GREY} textAnchor="end">
        {t(`${F}.axis`)}
      </text>
      <line
        x1="120"
        y1={COST}
        x2="650"
        y2={COST}
        stroke={GREY}
        strokeWidth="1.2"
        strokeDasharray="2 4"
      />
      <text x="112" y={COST - 4} fontSize="13" fill={GREY} textAnchor="end">
        {t(`${F}.cost1`)}
      </text>
      <text x="112" y={COST + 12} fontSize="13" fill={GREY} textAnchor="end">
        {t(`${F}.cost2`)}
      </text>
      <line
        x1={SOLD}
        y1={MENU}
        x2="650"
        y2={MENU}
        stroke={LINE}
        strokeDasharray="4 4"
      />
      <line
        x1={CAP}
        y1={capFrom}
        x2={CAP}
        y2="360"
        stroke={GREY}
        strokeWidth="1.2"
        strokeDasharray="6 4"
      />
      <text
        x={CAP}
        y={capFrom - 8}
        fontSize="13"
        fill={GREY}
        textAnchor="middle"
      >
        {t(`${F}.capacity`)}
      </text>
      <line
        x1={SOLD}
        y1={MENU}
        x2={SOLD}
        y2="360"
        stroke={LINE}
        strokeDasharray="4 4"
      />
      {children}
      <line
        x1="120"
        y1={MENU}
        x2={SOLD}
        y2={MENU}
        stroke={PLUM}
        strokeWidth="2.5"
      />
      <text
        x="112"
        y={MENU + 4}
        fontSize="13"
        fontWeight="700"
        fill={PLUM}
        textAnchor="end"
      >
        {t(`${F}.menu`)}
      </text>
      <line
        x1="120"
        y1="70"
        x2="640"
        y2="350"
        stroke={PINK}
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <text x="150" y="66" fontSize="13" fontWeight="700" fill={PINK}>
        {t(`${F}.demand`)}
      </text>
      <circle
        cx={SOLD}
        cy={MENU}
        r="5"
        fill={PLUM}
        stroke="#fff"
        strokeWidth="2"
      />
      <text
        x="203"
        y="382"
        fontSize="13"
        fontWeight="700"
        fill={PLUM}
        textAnchor="middle"
      >
        {t(`${F}.sold`)}
      </text>
      {under}
    </>
  );
}

/** The value a fixed price loses: demand above cost, between sold and capacity. */
export function LostFigure() {
  const t = useT();
  return (
    <Frame title={t(`${F}.lostTitle`)}>
      <Axes
        capFrom={40}
        under={
          <text
            x="403"
            y="382"
            fontSize="13"
            fontWeight="700"
            fill={PINK}
            textAnchor="middle"
          >
            {t(`${F}.empty`)}
          </text>
        }
      >
        <polygon
          points={`${SOLD},${MENU} ${CAP},${dem(CAP)} ${CAP},${COST} ${SOLD},${COST}`}
          fill={LPINK}
          stroke={PINK}
        />
        <text x="300" y="236" fontSize="15" fontWeight="700" fill={PLUM}>
          {t(`${F}.lost`)}
        </text>
        <text x="300" y="256" fontSize="13" fill={GREY}>
          {t(`${F}.lostSub`)}
        </text>
      </Axes>
    </Frame>
  );
}

/** Bids sell those tables one by one, each at its own private price. */
export function BidsFigure() {
  const t = useT();
  const xs = [287, 345, 403, 461, 520];
  return (
    <Frame title={t(`${F}.bidsTitle`)}>
      <Axes
        capFrom={120}
        under={
          <text
            x="403"
            y="382"
            fontSize="13"
            fontWeight="700"
            fill={GREEN}
            textAnchor="middle"
          >
            {t(`${F}.byBids`)}
          </text>
        }
      >
        {xs.slice(0, -1).map((a, i) => {
          const b = xs[i + 1];
          return (
            <g key={a}>
              <polygon
                points={`${a},${dem(a)} ${b},${dem(b)} ${a},${dem(b)}`}
                fill={LBLUE}
                stroke={BLUE}
                strokeWidth="0.8"
              />
              <rect
                x={a}
                y={dem(b)}
                width={b - a}
                height={COST - dem(b)}
                fill={LGREEN}
                stroke={GREEN}
                strokeWidth="0.8"
              />
            </g>
          );
        })}
        <rect
          x="132"
          y="196"
          width="12"
          height="12"
          rx="2"
          fill={LBLUE}
          stroke={BLUE}
        />
        <text x="150" y="207" fontSize="13" fill={PLUM}>
          {t(`${F}.saves`)}
        </text>
        <rect
          x="132"
          y="220"
          width="12"
          height="12"
          rx="2"
          fill={LGREEN}
          stroke={GREEN}
        />
        <text x="150" y="231" fontSize="13" fill={PLUM}>
          {t(`${F}.earns`)}
        </text>
      </Axes>
    </Frame>
  );
}
