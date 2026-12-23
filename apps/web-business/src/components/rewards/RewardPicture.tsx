"use client";

import { useId, useState } from "react";

const W = 375;
const H = 144;

/** The guest's card picture (the system's RewardCard), as the server draws it
 *  in supabase `_shared/rewards/card-picture.ts`: the place's photo, darker
 *  toward its foot, and one centred row of circles, white once visited. With
 *  no photo, ink with the brand's glow. No words sit on it. */
export function RewardPicture({ photo, total, filled, alt }: { photo: string | null; total: number; filled: number; alt: string }) {
  const id = useId();
  const [broken, setBroken] = useState<string | null>(null);
  const shown = photo && broken !== photo ? photo : null;
  const d = Math.min((W * 0.78) / (total + (total - 1) * 0.42), H * 0.235);
  const gap = d * 0.42;
  const r = d / 2;
  const first = (W - (total * d + (total - 1) * gap)) / 2 + r;
  const cy = H - H * 0.16 - r;
  return (
    <div role="img" aria-label={alt} className="bg-ds-ink rounded-ds-md relative w-full overflow-hidden" style={{ aspectRatio: `${W} / ${H}` }}>
      {shown ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={shown} alt="" onError={() => setBroken(shown)} className="absolute inset-0 size-full object-cover" style={{ objectPosition: "50% 38%" }} />
      ) : null}
      <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 size-full" aria-hidden>
        <defs>
          <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#000" stopOpacity=".16" />
            <stop offset=".38" stopColor="#000" stopOpacity=".26" />
            <stop offset=".62" stopColor="#000" stopOpacity=".62" />
            <stop offset="1" stopColor="#000" stopOpacity=".8" />
          </linearGradient>
          <radialGradient id={`${id}g`} cx=".82" cy=".05" r=".95">
            <stop offset="0" stopColor="var(--ds-tint)" stopOpacity=".5" />
            <stop offset=".55" stopColor="var(--ds-tint)" stopOpacity=".12" />
            <stop offset="1" stopColor="var(--ds-tint)" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width={W} height={H} fill={`url(#${id}${shown ? "f" : "g"})`} />
        {Array.from({ length: total }, (_, i) => (
          <circle
            key={i}
            cx={first + i * (d + gap)}
            cy={cy}
            r={r}
            {...(i < filled ? { fill: "#fff" } : { fill: "#000", fillOpacity: 0.38, stroke: "#fff", strokeOpacity: 0.92, strokeWidth: Math.max(1.25, r * 0.11) })}
          />
        ))}
      </svg>
    </div>
  );
}
