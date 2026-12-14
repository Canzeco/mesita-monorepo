"use client";

import { useRouter } from "next/navigation";
import { useT } from "@/i18n/useT";

// BID CREDITS IS COMING SOON (MESITA-6839): the phone's bid-soon screen
// (apps/mobile/src/features/pay/screens/bid-soon-screen.tsx) on the web. A
// Soon tag, the title and one line, the blue box with the bonus falling from
// 50% to 20% over 15 minutes, then five steps. Got it goes back. No server
// read: bids are off at launch.

const STEPS = [
  ["send", "sendLine"],
  ["compete", "competeLine"],
  ["credits", "creditsLine"],
  ["bonus", "bonusLine"],
  ["none", "noneLine"],
] as const;

// A quarter of the line falls (15 of the bid's 60 minutes), the rest holds.
const ELBOW = 8 + 310 * 0.25;
const LINE = `M8 28 L${ELBOW} 84 L318 84`;

export function BidSoonPage() {
  const t = useT();
  const router = useRouter();
  const w = (key: string) => t(`guest.bidsSoon.${key}`);
  return (
    <div className="mx-auto flex min-h-full w-full max-w-xl flex-col gap-4 bg-neutral-100 px-4 py-6" data-guest-bids-soon>
      <div className="flex flex-col items-start gap-2">
        <span className="rounded-full bg-[#2563EB] px-3 py-1 text-sm font-bold text-white">{w("soon")}</span>
        <h1 className="text-2xl font-bold">{w("title")}</h1>
        <p className="text-muted-foreground">{w("lede")}</p>
      </div>
      <div className="flex flex-col gap-4 rounded-[10px] bg-[#2563EB] p-6 text-white">
        <div>
          <p className="mb-1 text-sm font-bold uppercase">{w("yourBonus")}</p>
          <p className="font-bold">{w("starts")}</p>
        </div>
        <div className="relative w-full" style={{ aspectRatio: "326 / 112" }} role="img" aria-label={w("starts")}>
          <svg className="h-full w-full" viewBox="0 0 326 112" aria-hidden>
            <path d={`${LINE} V112 H8 Z`} fill="rgba(255,255,255,0.18)" />
            <path d={LINE} fill="none" stroke="#fff" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
            <circle cx={8} cy={28} r={6} fill="#fff" />
            <circle cx={318} cy={84} r={6} fill="#fff" />
          </svg>
          <span className="absolute top-1 left-[7%] text-xl font-bold">50%</span>
          <span className="absolute top-[40%] right-0 text-xl font-bold">20%</span>
        </div>
        <div className="flex justify-between text-sm font-bold">
          <span>{w("now")}</span>
          <span>{w("later")}</span>
        </div>
      </div>
      <ol className="rounded-[10px] bg-white">
        {STEPS.map(([title, line], i) => (
          <li key={title} className="flex min-h-[72px] items-center gap-4 border-neutral-200 px-6 py-2 [&+&]:border-t">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-neutral-950 text-sm font-bold text-white">
              {i + 1}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="font-bold">{w(title)}</span>
              <span className="text-muted-foreground text-sm">{w(line)}</span>
            </span>
          </li>
        ))}
      </ol>
      <button
        type="button"
        onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
        className="h-12 rounded-full bg-[#2563EB] font-bold text-white transition hover:opacity-90"
      >
        {w("gotIt")}
      </button>
    </div>
  );
}
