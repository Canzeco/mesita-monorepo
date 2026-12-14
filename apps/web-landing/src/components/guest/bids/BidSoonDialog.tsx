"use client";

import { useEffect, useState } from "react";
import { BadgePercent } from "lucide-react";
import { useT } from "@/i18n/useT";
import { LocalDialog } from "../home/LocalDialog";
import { CloseButton, ModalHead, PRIMARY, Steps } from "../modal/parts";

// BID CREDITS IS COMING SOON (MESITA-6839; a modal since MESITA-6887, Pato
// 2026-12-13: "add a coming soon, and when someone click it, display a modal
// of how it works"): the phone's bid-soon sheet
// (apps/mobile/src/features/pay/screens/bid-soon-screen.tsx) on the web. A
// Soon tag, the title and one line, the blue box with the bonus falling
// from 50% to 20% over 15 minutes, then five steps. Got it closes. The
// Design canvas's look since MESITA-6946; blue, Bids' colour (MESITA-6955,
// Pato: "bids must actually be blue"). No server read:
// bids are off at launch. A place's Bid Credits opens it (openBidsSoon); the
// one BidSoonDialog in the shell listens, as AppDialogs does.

const BIDS_SOON_EVENT = "mesita:bids-soon";

export function openBidsSoon(): void {
  window.dispatchEvent(new Event(BIDS_SOON_EVENT));
}

const STEPS = [
  ["send", "sendLine"],
  ["compete", "competeLine"],
  ["credits", "creditsLine"],
  ["bonus", "bonusLine"],
  ["none", "noneLine"],
] as const;

// A quarter of the line falls (15 of the bid's 60 minutes), the rest holds.
const ELBOW = 8 + 310 * 0.25;
const LINE = `M8 10 L${ELBOW} 64 L318 64`;

export function BidSoonDialog() {
  const t = useT();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener(BIDS_SOON_EVENT, on);
    return () => window.removeEventListener(BIDS_SOON_EVENT, on);
  }, []);
  const w = (key: string) => t(`guest.bidsSoon.${key}`);
  const close = () => setOpen(false);
  return (
    <LocalDialog open={open} onClose={close} ariaLabel={w("title")} fit>
      <div className="relative flex min-h-0 flex-col overflow-y-auto" data-guest-bids-soon>
        <CloseButton onClick={close} />
        <ModalHead
          Icon={BadgePercent}
          title={w("title")}
          line={w("lede")}
          tag={
            <span className="self-start rounded-full bg-[#2563EB] px-2.5 py-1 text-xs font-bold text-white">
              {w("soon")}
            </span>
          }
        />
        <div className="flex flex-col gap-[18px] px-6 pt-5 pb-6">
          <div className="flex flex-col gap-2.5 rounded-[18px] bg-[#2563EB] p-4 text-white">
            <div className="flex justify-between gap-3 text-[13px] text-white/80">
              <span>{w("yourBonus")}</span>
              <span className="text-right">{w("starts")}</span>
            </div>
            <div className="relative w-full" style={{ aspectRatio: "326 / 80" }} role="img" aria-label={w("starts")}>
              <svg className="h-full w-full" viewBox="0 0 326 80" aria-hidden>
                <path d={LINE} fill="none" stroke="#ffffff" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="absolute top-[2px] left-[9%] text-[15px] font-extrabold">50%</span>
              <span className="absolute top-[22%] right-0 text-[15px] font-extrabold">20%</span>
            </div>
            <div className="flex justify-between text-xs text-white/70">
              <span>{w("now")}</span>
              <span>{w("later")}</span>
            </div>
          </div>
          <Steps rows={STEPS.map(([title, line]) => ({ title: w(title), line: w(line) }))} />
          <button type="button" onClick={close} className={`${PRIMARY} bg-[#2563EB] focus-visible:ring-[#2563EB]`}>
            {w("gotIt")}
          </button>
        </div>
      </div>
    </LocalDialog>
  );
}
