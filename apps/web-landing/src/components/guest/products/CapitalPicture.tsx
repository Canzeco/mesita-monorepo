// MESITA CAPITAL'S PICTURE (MESITA-8164; Pato, 2026-12-30: "crea una imagen
// como de capital, no como una app"): a growing chart whose bars are people,
// for "Liquidity that comes with customers." No figures: it promises none.

const BAR = 72;
const STEP = 98;
const HEIGHT = 420;
const HEAD = 26;
/** Each bar's height and how strong its pink is. */
const BARS = [
  [52, 0.12],
  [72, 0.16],
  [98, 0.22],
  [128, 0.3],
  [164, 0.4],
  [204, 0.52],
  [248, 0.66],
  [296, 0.82],
  [344, 1],
] as const;

export function CapitalPicture({ label }: { label: string }) {
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${STEP * (BARS.length - 1) + BAR} ${HEIGHT}`}
      className="text-ds-pink-600 w-full max-w-[856px]"
    >
      <defs>
        <linearGradient id="capital-bar" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="currentColor" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0.55" />
        </linearGradient>
      </defs>
      {BARS.map(([height, opacity], i) => {
        const x = i * STEP;
        const top = HEIGHT - height;
        return (
          <g key={height} opacity={opacity}>
            <circle
              cx={x + BAR / 2}
              cy={top - HEAD - 8}
              r={HEAD}
              fill="currentColor"
            />
            <path
              d={`M${x} ${HEIGHT}V${top + BAR / 2}a${BAR / 2} ${BAR / 2} 0 0 1 ${BAR} 0V${HEIGHT}z`}
              fill="url(#capital-bar)"
            />
          </g>
        );
      })}
    </svg>
  );
}
