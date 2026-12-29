import Image from "next/image";
import {
  Briefcase,
  ChartColumn,
  ChevronRight,
  Lock,
  Percent,
  Store,
} from "lucide-react";
import { cn } from "@/lib/utils";

// THE PORTAL ON A COMPUTER (MESITA-8136; Pato, 2026-12-29: "leave a computer
// still, not portal floating", designs/businesses-section/): Mesita Business
// on Prepayments, on the screen of a drawn laptop, as Consumers has its
// phone. It is a picture, with example names and amounts, in English in both
// languages, as the console's page names are. The screen is laid out 960px
// wide and shrunk whole. When the console's look changes much, draw it again.

const MENU = [
  { name: "Activity", Icon: ChartColumn },
  { name: "Profile", Icon: Store },
  { name: "Prepaid", Icon: Percent },
  { name: "Business", Icon: Briefcase },
] as const;
const TABS = [
  "Customers",
  "Views",
  "Reservations",
  "Prepayments",
  "Bills",
  "Gifts",
  "Payouts",
] as const;
const STATS = [
  ["Vouchers sold", "7"],
  ["Guests paid", "MX$5,900"],
  ["Bonus given", "MX$970"],
  ["Refunded", "MX$0"],
] as const;
const VOUCHERS = [
  ["Ana", "Big Voucher", "MX$2,000", "+MX$400"],
  ["Luis", "Medium Voucher", "MX$500", "+MX$50"],
  ["Sofía", "Small Voucher", "MX$200", "+MX$10"],
  ["Diego", "Medium Voucher", "MX$500", "+MX$50"],
  ["Mariana", "Big Voucher", "MX$2,000", "+MX$400"],
  ["Pablo", "Medium Voucher", "MX$500", "+MX$50"],
  ["Elena", "Small Voucher", "MX$200", "+MX$10"],
] as const;

const ROW = "grid grid-cols-[1.1fr_1.4fr_1fr_1fr] items-center px-[18px]";

export function Computer({
  label,
  className,
}: {
  label: string;
  className?: string;
}) {
  return (
    <div
      role="img"
      aria-label={label}
      className={cn(
        "flex w-[740px] flex-none flex-col items-center",
        className,
      )}
      data-computer
    >
      <div className="bg-ds-ink rounded-t-[20px] p-2.5 pt-4 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.22)]">
        <div className="h-[600px] w-[960px] [zoom:0.64] overflow-hidden rounded-[8px]">
          <Screen />
        </div>
      </div>
      <div className="from-ds-paper relative h-4 w-full rounded-b-[14px] bg-linear-to-b to-[#b9b6b6] shadow-[inset_0_1px_0_rgba(26,7,8,0.18),inset_0_-1px_0_rgba(26,7,8,0.22)]">
        <span className="bg-ds-ink/15 absolute inset-x-0 top-0 mx-auto h-[7px] w-[112px] rounded-b-[8px]" />
      </div>
    </div>
  );
}

function Screen() {
  return (
    <div className="flex h-full flex-col text-left">
      <div className="bg-ds-fill flex h-10 flex-none items-center gap-1.5 px-3.5">
        <span className="bg-ds-ink/20 size-2.5 rounded-full" />
        <span className="bg-ds-ink/20 size-2.5 rounded-full" />
        <span className="bg-ds-ink/20 size-2.5 rounded-full" />
        <span className="bg-ds-paper text-ds-muted mx-auto flex h-6 items-center gap-1.5 rounded-full px-14 text-[13px] leading-4">
          <Lock className="size-3" />
          business.mesita.ai
        </span>
        <span className="w-[42px]" />
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="bg-ds-ink flex w-[184px] flex-none flex-col gap-1 border-r border-white/15 px-2.5 py-[18px]">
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
          {MENU.map(({ name, Icon }, i) => (
            <span
              key={name}
              className={cn(
                "flex h-10 items-center gap-3 rounded-full px-3 text-[15px]",
                i === 0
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
          <div className="bg-ds-ink text-ds-on-dark px-6 py-[18px]">
            <span className="block text-[22px] leading-7 font-bold">
              Activity
            </span>
            <span className="mt-3 flex rounded-[14px] bg-white/10 p-1 text-[13px] leading-[18px] font-semibold">
              {TABS.map((name) => (
                <span
                  key={name}
                  className={cn(
                    "flex h-8 flex-auto items-center justify-center rounded-[10px] px-1.5 whitespace-nowrap",
                    name === "Prepayments" && "bg-ds-paper text-ds-ink",
                  )}
                >
                  {name}
                </span>
              ))}
            </span>
          </div>
          <div className="flex flex-col gap-3.5 px-6 py-[18px]">
            <div className="bg-ds-paper divide-ds-separator grid grid-cols-4 divide-x rounded-2xl">
              {STATS.map(([name, value]) => (
                <span key={name} className="px-[18px] py-3.5">
                  <span className="text-ds-muted block text-[13px] leading-[18px]">
                    {name}
                  </span>
                  <span className="mt-0.5 block text-[22px] leading-7 font-bold tabular-nums">
                    {value}
                  </span>
                </span>
              ))}
            </div>
            <div className="bg-ds-paper overflow-hidden rounded-2xl">
              <span className={cn(ROW, "text-ds-muted h-9 text-[13px]")}>
                <span>Guest</span>
                <span>Voucher</span>
                <span className="text-right">Paid</span>
                <span className="text-right">Bonus</span>
              </span>
              {VOUCHERS.map(([guest, voucher, paid, bonus]) => (
                <span
                  key={guest}
                  className={cn(
                    ROW,
                    "border-ds-separator h-[38px] border-t text-[15px] tabular-nums",
                  )}
                >
                  <span className="font-semibold">{guest}</span>
                  <span>{voucher}</span>
                  <span className="text-right">{paid}</span>
                  <span className="text-ds-status-green-ink text-right font-semibold">
                    {bonus}
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
