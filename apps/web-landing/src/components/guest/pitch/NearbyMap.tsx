"use client";

import Image from "next/image";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

const S = "guest.apps.listing.scenes";

/** Where each photo pin stands, a phone's place first. */
const PINS = [
  ["pin-1", "top-[14%] left-[14%] lg:top-[30%] lg:left-[16%]"],
  ["pin-2", "top-[16%] left-[87%] lg:top-[27%] lg:left-[80%]"],
  ["pin-3", "top-[34%] left-[73%] lg:top-[67%] lg:left-[87%]"],
  ["pin-4", "top-[33%] left-[28%] lg:top-[74%] lg:left-[23%]"],
] as const;

const PIN =
  "absolute -translate-x-1/2 -translate-y-1/2 rounded-full p-1 shadow-[0_10px_24px_rgba(26,7,8,0.24)] lg:p-[5px]";

function Pin({ photo, className }: { photo: string; className: string }) {
  return (
    <span className={cn(PIN, className)}>
      <span className="relative block size-full overflow-hidden rounded-full">
        <Image
          src={`/guest/pages/${photo}.webp`}
          alt=""
          fill
          sizes="200px"
          className="object-cover"
        />
      </span>
    </span>
  );
}

/** Discovery: a drawn map in Discover's colours, places as photo pins, and
 *  the open one's card. */
export function NearbyMap() {
  const t = useT();
  return (
    <div className="bg-ds-fill relative h-[580px] overflow-hidden rounded-[28px] lg:h-[600px] lg:rounded-[36px]">
      <svg
        viewBox="0 0 1200 600"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 size-full"
      >
        <path
          d="M690 40l190-30 40 150-170 50zM60 250l150-20 20 110-150 30z"
          fill="var(--ds-map-park)"
        />
        <g stroke="var(--ds-map-road)" fill="none" strokeLinecap="round">
          <path
            strokeWidth="11"
            d="M-20 60L560 30 1220 60M-20 330C300 380 620 300 1220 340M130-20l40 660M560-20c10 200-30 420 20 660M740-20c-10 260 30 400 10 660M1090-20l-30 660M-20 410C400 440 760 380 1220 420M330 90L930 100M350 260L940 250"
          />
        </g>
        <path
          d="M-20 470C160 430 240 540 420 500S700 400 860 450s240 40 380-30V640H-20z"
          fill="var(--ds-map-water)"
        />
        <path
          d="M-20 180C200 150 380 210 620 170S1000 210 1230 130M330-20C350 160 300 330 380 640M930-20c-40 200 30 330 0 660"
          stroke="var(--ds-map-road)"
          strokeWidth="22"
          fill="none"
        />
      </svg>
      {PINS.map(([photo, at]) => (
        <Pin
          key={photo}
          photo={photo}
          className={cn("bg-ds-paper size-16 lg:size-[84px]", at)}
        />
      ))}
      <Pin
        photo="discovery-place"
        className="bg-ds-map-pin-selected top-[13%] left-1/2 size-20 lg:top-[21%] lg:size-[104px]"
      />
      <span className="bg-ds-map-you border-ds-paper absolute top-[49%] left-[28%] hidden size-[26px] rounded-full border-[5px] shadow-[0_0_0_18px_rgba(37,99,235,0.16)] lg:block" />
      <div className="bg-ds-paper absolute bottom-6 left-1/2 w-[calc(100%-48px)] max-w-[340px] -translate-x-1/2 overflow-hidden rounded-[28px] shadow-[0_30px_60px_-16px_rgba(26,7,8,0.36)] lg:top-[35%] lg:bottom-auto lg:max-w-[380px]">
        <div className="relative h-[190px] lg:h-[230px]">
          <Image
            src="/guest/pages/discovery-place.webp"
            alt=""
            fill
            sizes="380px"
            className="object-cover object-[50%_60%]"
          />
        </div>
        <div className="px-[22px] pt-[18px] pb-[22px]">
          <p className="text-[22px] leading-7 font-semibold tracking-[-0.02em]">
            {t(`${S}.cafe`)}
          </p>
          <p className="text-ds-muted text-[16px] leading-6">
            {t(`${S}.cafeFacts`)}
            <br />
            {t(`${S}.cafeCounts`)}
          </p>
        </div>
      </div>
    </div>
  );
}
