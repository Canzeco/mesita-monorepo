"use client";

import Image from "next/image";
import {
  Briefcase,
  ChartColumn,
  ChevronRight,
  Lock,
  Percent,
  Store,
} from "lucide-react";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

// THE PORTAL IN BUSINESSES (MESITA-8133; Pato, 2026-12-29: "La de tocar
// promesas", designs/businesses-section/): Mesita Business drawn in a browser
// window, one screen a promise. It is a picture, with example names and
// amounts; its page names stay English in both languages, as the console's
// do. When the console's look changes much, draw it again here.

const P = "guest.mesita.businesses.screen";

export type Promise3 = "discovered" | "prepaid" | "capital";

const MENU = [
  { name: "Activity", Icon: ChartColumn },
  { name: "Profile", Icon: Store },
  { name: "Prepaid", Icon: Percent },
  { name: "Business", Icon: Briefcase },
] as const;

/** Each screen's page, its tabs, and the three tabs a phone has room for. */
const PAGES = {
  discovered: {
    page: "Activity",
    tab: "Views",
    phone: ["Customers", "Views", "Reservations"],
  },
  prepaid: {
    page: "Activity",
    tab: "Prepayments",
    phone: ["Views", "Prepayments", "Bills"],
  },
  capital: {
    page: "Business",
    tab: "Account",
    phone: ["Account", "Premier", "Team"],
  },
} as const;
const TABS = {
  Activity: [
    "Customers",
    "Views",
    "Reservations",
    "Prepayments",
    "Bills",
    "Gifts",
    "Payouts",
  ],
  Business: ["Account", "Premier", "Team", "Place"],
} as const;

const VOUCHERS = [
  ["Ana", "Big Voucher", "MX$2,000", "+MX$400"],
  ["Luis", "Medium Voucher", "MX$500", "+MX$50"],
  ["Sofía", "Small Voucher", "MX$200", "+MX$10"],
  ["Diego", "Medium Voucher", "MX$500", "+MX$50"],
  ["Mariana", "Big Voucher", "MX$2,000", "+MX$400"],
  ["Pablo", "Medium Voucher", "MX$500", "+MX$50"],
  ["Elena", "Small Voucher", "MX$200", "+MX$10"],
] as const;
/** Fourteen days of views, each a percent of the chart's height. */
const DAYS = [38, 47, 42, 57, 52, 76, 82, 50, 58, 54, 68, 64, 91, 100];

const CARD = "bg-ds-paper rounded-2xl";
const NOTE = "text-ds-muted text-[13px] leading-[18px]";

export function Portal({
  promise,
  className,
}: {
  promise: Promise3;
  className?: string;
}) {
  const t = useT();
  const { page, tab, phone } = PAGES[promise];
  return (
    <div
      role="img"
      aria-label={t(`${P}.${promise}`)}
      className={cn(
        "border-ds-ink/15 flex flex-col overflow-hidden rounded-t-[14px] border border-b-0 text-left shadow-[0_30px_70px_-24px_rgba(26,7,8,0.38)]",
        className,
      )}
      data-portal={promise}
    >
      <div className="bg-ds-fill border-ds-ink/10 flex h-10 flex-none items-center gap-1.5 border-b px-3.5">
        <span className="bg-ds-ink/20 size-2.5 rounded-full" />
        <span className="bg-ds-ink/20 size-2.5 rounded-full" />
        <span className="bg-ds-ink/20 size-2.5 rounded-full" />
        <span className="bg-ds-paper text-ds-muted mx-auto flex h-6 items-center gap-1.5 rounded-full px-3.5 text-[12px] leading-4 lg:px-14">
          <Lock className="size-3" />
          business.mesita.ai
        </span>
        <span className="w-[42px]" />
      </div>
      <div
        key={promise}
        className="flex min-h-0 flex-1 motion-safe:animate-[portal-in_.45s_ease] lg:[zoom:0.86]"
      >
        <div className="bg-ds-ink hidden w-[184px] flex-none flex-col gap-1 border-r border-white/15 px-2.5 py-[18px] lg:flex">
          <span className="text-ds-on-dark px-3 pb-2.5 text-[17px] leading-[22px] font-bold">
            Mesita
          </span>
          <span className="text-ds-on-dark mb-2 flex h-11 items-center gap-2.5 rounded-xl bg-white/10 px-2 text-[15px] font-semibold">
            <Image
              src="/guest/screens/terraza.webp"
              alt=""
              width={28}
              height={28}
              className="size-7 rounded-lg"
            />
            <span className="flex-1">Terraza</span>
            <ChevronRight className="text-ds-on-dark-muted size-4" />
          </span>
          {MENU.map(({ name, Icon }) => (
            <span
              key={name}
              className={cn(
                "flex h-10 items-center gap-3 rounded-full px-3 text-[15px]",
                name === page
                  ? "bg-ds-pink-950 text-ds-pink-200 font-semibold"
                  : "text-ds-on-dark-muted",
              )}
            >
              <Icon className="size-[18px]" />
              {name}
            </span>
          ))}
        </div>
        <div className="bg-ds-page flex min-w-0 flex-1 flex-col">
          <div className="bg-ds-ink text-ds-on-dark px-4 py-[18px] lg:px-6">
            <span className="block text-[22px] leading-7 font-bold">
              {page}
            </span>
            <span className="mt-3 flex rounded-[14px] bg-white/10 p-1 text-[13px] leading-[18px] font-semibold">
              {TABS[page].map((name) => (
                <span
                  key={name}
                  className={cn(
                    "h-8 flex-auto items-center justify-center rounded-[10px] px-1.5 whitespace-nowrap lg:flex",
                    (phone as readonly string[]).includes(name)
                      ? "flex"
                      : "hidden",
                    name === tab && "bg-ds-paper text-ds-ink",
                  )}
                >
                  {name}
                </span>
              ))}
            </span>
          </div>
          <div className="flex flex-col gap-3.5 p-3.5 lg:px-6 lg:py-[18px]">
            {promise === "discovered" && <Views />}
            {promise === "prepaid" && <Prepayments />}
            {promise === "capital" && <Capital />}
          </div>
        </div>
      </div>
    </div>
  );
}

function Stats({ of }: { of: readonly (readonly [string, string])[] }) {
  return (
    <div
      className={cn(
        CARD,
        "grid overflow-hidden",
        of.length === 4 ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-3",
      )}
    >
      {of.map(([label, value]) => (
        <span
          key={label}
          className="border-ds-separator -mt-px -ml-px border-t border-l px-3.5 py-3.5 lg:px-[18px]"
        >
          <span className={cn(NOTE, "block")}>{label}</span>
          <span className="mt-0.5 block text-[22px] leading-7 font-bold tabular-nums">
            {value}
          </span>
        </span>
      ))}
    </div>
  );
}

function Views() {
  const t = useT();
  return (
    <>
      <Stats
        of={[
          ["Views", "1,240"],
          ["Opens", "186"],
          ["Likes", "42"],
        ]}
      />
      <div className={cn(CARD, "px-[18px] pt-4 pb-3.5")}>
        <span className="block text-[17px] leading-[22px] font-bold">
          Mesita Views
        </span>
        <span className={cn(NOTE, "block")}>{t(`${P}.days`)}</span>
        <div className="border-ds-separator mt-3.5 flex h-[90px] items-end gap-1 border-b lg:h-[100px] lg:gap-2">
          {DAYS.map((height, day) => (
            <span
              key={day}
              className="bg-ds-tint flex-1 rounded-t-[4px] lg:rounded-t-[6px]"
              style={{ height: `${height}%` }}
            />
          ))}
        </div>
        <span className={cn(NOTE, "flex justify-between pt-2")}>
          <span>{t(`${P}.from`)}</span>
          <span>{t(`${P}.today`)}</span>
        </span>
      </div>
    </>
  );
}

function Prepayments() {
  const columns = "lg:grid lg:grid-cols-[1.1fr_1.4fr_1fr_1fr] lg:items-center";
  return (
    <>
      <Stats
        of={[
          ["Vouchers sold", "7"],
          ["Guests paid", "MX$5,900"],
          ["Bonus given", "MX$970"],
          ["Refunded", "MX$0"],
        ]}
      />
      <div className={cn(CARD, "overflow-hidden")}>
        <span className="block px-3.5 py-3 text-[17px] leading-[22px] font-bold lg:hidden">
          Vouchers
        </span>
        <span className={cn(NOTE, columns, "hidden h-9 px-[18px]")}>
          <span>Guest</span>
          <span>Voucher</span>
          <span className="text-right">Paid</span>
          <span className="text-right">Bonus</span>
        </span>
        {VOUCHERS.map(([guest, voucher, paid, bonus]) => (
          <span
            key={guest}
            className={cn(
              columns,
              "border-ds-separator grid grid-cols-[1fr_auto] border-t px-3.5 py-2 text-[15px] leading-5 tabular-nums lg:h-11 lg:px-[18px] lg:py-0",
            )}
          >
            <span className="font-semibold">{guest}</span>
            <span className="text-ds-muted lg:text-ds-ink order-3 text-[13px] lg:order-none lg:text-[15px]">
              {voucher}
            </span>
            <span className="text-right font-semibold lg:font-normal">
              {paid}
            </span>
            <span className="text-ds-status-green-ink order-4 text-right text-[13px] lg:text-[15px] lg:font-semibold">
              {bonus}
            </span>
          </span>
        ))}
      </div>
    </>
  );
}

function Capital() {
  const t = useT();
  return (
    <div className="grid gap-3.5 lg:grid-cols-2">
      <Capacity
        name="Growth capacity"
        line={t(`${P}.growth`)}
        amount="MX$180,000"
        left={t(`${P}.growthLeft`)}
        used={0}
        soon={t(`${P}.soon`)}
      />
      <Capacity
        name="Prepaid capacity"
        line={t(`${P}.prepay`)}
        amount="MX$136,000"
        left={t(`${P}.prepayLeft`)}
        used={24}
      />
    </div>
  );
}

function Capacity({
  name,
  line,
  amount,
  left,
  used,
  soon,
}: {
  name: string;
  line: string;
  amount: string;
  left: string;
  /** Percent of the bar that is filled. */
  used: number;
  soon?: string;
}) {
  return (
    <div className={cn(CARD, "p-[18px]")}>
      <span className="flex items-center justify-between gap-2 text-[17px] leading-[22px] font-bold">
        {name}
        {soon && (
          <span className="bg-ds-fill text-ds-muted rounded-full px-2.5 py-0.5 text-[12px] leading-4 font-semibold whitespace-nowrap">
            {soon}
          </span>
        )}
      </span>
      <span className={cn(NOTE, "mt-0.5 block")}>{line}</span>
      <span className="mt-3.5 block text-[28px] leading-[34px] font-bold tabular-nums">
        {amount}
      </span>
      <span className="block text-[15px] leading-5">{left}</span>
      <span className="bg-ds-fill-strong mt-3.5 block h-2 overflow-hidden rounded-full">
        <span
          className="bg-ds-ink block h-2 rounded-full"
          style={{ width: `${used}%` }}
        />
      </span>
    </div>
  );
}
