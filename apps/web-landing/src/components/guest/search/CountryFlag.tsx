import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

// A CITY'S MARK IS ITS COUNTRY'S FLAG, IN A CIRCLE (MESITA-6705, MESITA-6739).
// Drawn here, simplified for 24 to 40px, and not the flag emoji: Windows has
// none and shows the letters "MX" instead (MESITA-8197). Every country of
// lib/cities.ts has one.

const across = (a: string, b: string, c: string) => (
  <>
    <path fill={a} d="M0 0h12v36H0z" />
    <path fill={b} d="M12 0h12v36H12z" />
    <path fill={c} d="M24 0h12v36H24z" />
  </>
);
const down = (a: string, b: string, c: string) => (
  <>
    <path fill={a} d="M0 0h36v12H0z" />
    <path fill={b} d="M0 12h36v12H0z" />
    <path fill={c} d="M0 24h36v12H0z" />
  </>
);

const FLAGS: Record<string, ReactNode> = {
  mx: (
    <>
      {across("#006847", "#fff", "#ce1126")}
      <path
        d="M14.6 19.4a3.6 3.6 0 0 0 6.8 0"
        fill="none"
        stroke="#3f8f4f"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path
        fill="#8c5a2b"
        d="M17.2 13.6c1.7-.5 3.4.8 3.3 2.5-.1 1.6-1.3 2.9-2.8 3-1.2.1-2-.7-1.9-1.7.1-.8.8-1.2.7-1.9-.1-.7-.2-1.6.7-1.9z"
      />
    </>
  ),
  us: (
    <>
      <path fill="#fff" d="M0 0h36v36H0z" />
      <path
        fill="#c8283c"
        d="M0 0h36v4H0zM0 8h36v4H0zM0 16h36v4H0zM0 24h36v4H0zM0 32h36v4H0z"
      />
      <path fill="#2f3f75" d="M0 0h19v20H0z" />
      <path
        d="M4 7h.01M9 7h.01M14 7h.01M6.5 11h.01M11.5 11h.01M16.5 11h.01M4 15h.01M9 15h.01M14 15h.01"
        stroke="#fff"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </>
  ),
  ca: (
    <>
      <path fill="#fff" d="M0 0h36v36H0z" />
      <path fill="#d52b1e" d="M0 0h8v36H0zM28 0h8v36h-8z" />
      <path
        fill="#d52b1e"
        d="m18 9 1.7 3.2 1.9-1-.8 4.6 2.4-2.4.5 1.4 2.5-.4-1 2.6 1.2.8-4.3 3.4.5 1.6-4-.6.1 4h-1.4l.1-4-4 .6.5-1.6-4.3-3.4 1.2-.8-1-2.6 2.5.4.5-1.4 2.4 2.4-.8-4.6 1.9 1z"
      />
    </>
  ),
  gb: (
    <>
      <path fill="#1f2f6b" d="M0 0h36v36H0z" />
      <path d="M0 0l36 36M36 0 0 36" stroke="#fff" strokeWidth="7" />
      <path d="M0 0l36 36M36 0 0 36" stroke="#cf142b" strokeWidth="2.6" />
      <path d="M18 0v36M0 18h36" stroke="#fff" strokeWidth="11" />
      <path d="M18 0v36M0 18h36" stroke="#cf142b" strokeWidth="6.4" />
    </>
  ),
  fr: across("#21468b", "#fff", "#e1253b"),
  it: across("#008c45", "#f4f5f0", "#cd212a"),
  de: down("#1a1a1a", "#dd0000", "#ffce00"),
  es: (
    <>
      <path fill="#c60b1e" d="M0 0h36v36H0z" />
      <path fill="#ffc400" d="M0 9h36v18H0z" />
      <path fill="#ad1519" d="M9 14h6v5.5a3 3 0 0 1-6 0zM10 11.5h4V13h-4z" />
    </>
  ),
  nl: down("#ae1c28", "#fff", "#21468b"),
  jp: (
    <>
      <path fill="#fff" d="M0 0h36v36H0z" />
      <circle cx="18" cy="18" r="8.5" fill="#bc002d" />
    </>
  ),
  sg: (
    <>
      <path fill="#fff" d="M0 0h36v36H0z" />
      <path fill="#ee2536" d="M0 0h36v18H0z" />
      <path
        fill="#fff"
        d="M13.5 4.5a5.6 5.6 0 1 0 0 10.6 6.4 6.4 0 0 1 0-10.6z"
      />
      <path
        d="M19 6.2h.01M16.6 8.2h.01M21.4 8.2h.01M17.6 11.4h.01M20.4 11.4h.01"
        stroke="#fff"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </>
  ),
  id: (
    <>
      <path fill="#fff" d="M0 0h36v36H0z" />
      <path fill="#e2132b" d="M0 0h36v18H0z" />
    </>
  ),
  ae: (
    <>
      {down("#00732f", "#fff", "#1a1a1a")}
      <path fill="#e8112d" d="M0 0h11v36H0z" />
    </>
  ),
};

export function CountryFlag({
  countryId,
  color,
  size = 36,
  className,
}: {
  countryId: string;
  /** Behind a country with no flag here (lib/cities.ts). */
  color?: string;
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "bg-ds-fill block shrink-0 overflow-hidden rounded-full ring-1 ring-black/10",
        className,
      )}
      style={{ width: size, height: size, background: color }}
    >
      <svg viewBox="0 0 36 36" className="block size-full">
        {FLAGS[countryId]}
      </svg>
    </span>
  );
}
