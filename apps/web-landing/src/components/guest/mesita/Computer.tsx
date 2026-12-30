import Image from "next/image";
import {
  Briefcase,
  ChartColumn,
  ChevronDown,
  ChevronRight,
  Code,
  Crown,
  Globe,
  Lock,
  Plus,
  Search,
  Settings,
  Store,
} from "lucide-react";
import type { ReactNode } from "react";
import { Wordmark } from "@/components/brand/Wordmark";
import { cn } from "@/lib/utils";

// THE PORTAL ON A COMPUTER (MESITA-8136; Pato, 2026-12-29: "leave a computer
// still, not portal floating", designs/businesses-section/): Mesita Business
// on Vouchers, on the screen of a drawn laptop, in the metal and
// black of Consumers' phone (pitch/PhoneFrame.tsx). It is a picture, with example names and amounts, in English in both
// languages, as the console's page names are. The screen is laid out 960px
// wide and shrunk whole. When the console's look changes much, draw it again.

const MENU = [
  { name: "Activity", Icon: ChartColumn, soon: false },
  { name: "Profile", Icon: Store, soon: false },
  { name: "Premier", Icon: Crown, soon: false },
  { name: "Partner", Icon: Briefcase, soon: false },
  { name: "Google", Icon: Globe, soon: true },
  { name: "Developers", Icon: Code, soon: true },
  { name: "Settings", Icon: Settings, soon: false },
] as const;
const TABS = [
  "Customers",
  "Views",
  "Reservations",
  "Vouchers",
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

/** A drawn laptop around a screen laid out 960px wide and shrunk whole. */
function Laptop({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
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
      {/* The lid: a metal edge, a black bezel with the camera, the screen. */}
      <div className="relative rounded-t-[22px] bg-[#0a0708] p-4 pt-5 shadow-[inset_0_0_0_2px_#8d8487,inset_0_0_0_4px_#2b2426,0_60px_90px_-36px_rgba(26,7,8,0.42)]">
        <span className="absolute inset-x-0 top-[7px] mx-auto size-[7px] rounded-full bg-[#2b2426] shadow-[inset_0_0_0_1.5px_#4b4346]" />
        <div className="rounded-[7px] shadow-[0_0_0_1px_#4b4346]">
          <div className="h-[600px] w-[960px] [zoom:0.62] overflow-hidden rounded-[11px]">
            {children}
          </div>
        </div>
      </div>
      {/* The base, seen from the front, with the notch that opens the lid. */}
      <div className="relative h-[18px] w-full rounded-t-[3px] rounded-b-[16px] bg-[linear-gradient(#8d8487,#4b4346_18%,#2b2426_60%,#0c090a)] shadow-[0_24px_30px_-16px_rgba(26,7,8,0.4)]">
        <span className="absolute inset-x-0 top-0 mx-auto h-2 w-[116px] rounded-b-[9px] bg-[linear-gradient(90deg,#1d181a,#3f383a_12%_88%,#1d181a)]" />
      </div>
    </div>
  );
}

/** A browser's bar over a screen, with the site's address. */
function Bar({ host }: { host: string }) {
  return (
    <div className="bg-ds-fill flex h-10 flex-none items-center gap-1.5 px-3.5">
      <span className="bg-ds-ink/20 size-2.5 rounded-full" />
      <span className="bg-ds-ink/20 size-2.5 rounded-full" />
      <span className="bg-ds-ink/20 size-2.5 rounded-full" />
      <span className="bg-ds-paper text-ds-muted mx-auto flex h-6 items-center gap-1.5 rounded-full px-14 text-[13px] leading-4">
        <Lock className="size-3" />
        {host}
      </span>
      <span className="w-[42px]" />
    </div>
  );
}

type Props = { label: string; className?: string };

/** Mesita Business on the laptop. */
export function Computer(props: Props) {
  return (
    <Laptop {...props}>
      <Screen />
    </Laptop>
  );
}

/** The picture the website's screen is drawn from: Discover as mesita.ai drew
 *  it on 2026-12-29, 1280 by 800, its map at the left, its places' photos at
 *  the right. */
const SHOT = "/guest/screens/mesita-web-wide.webp";
/** Real places near that map, none Premier or a Partner; `x` and `y` find
 *  each one's photo in the picture, in its own pixels. */
const PLACES = [
  {
    name: "Taquería Orinoco",
    what: "Taco restaurant · Tecnológico",
    x: 758,
    y: 160,
  },
  {
    name: "El Rey del Cabrito",
    what: "Mexican restaurant · Centro",
    x: 758,
    y: 380,
  },
  { name: "Bardot", what: "French restaurant · Valle", x: 758, y: 601 },
] as const;
const SITE_MENU = ["Guide", "Add", "Products", "About"] as const;

/** Mesita Guide on the laptop (MESITA-8144, redrawn MESITA-8194): its menu
 *  and its list over the map, English in both languages. Draw it again when
 *  the Guide's look changes much. */
export function WebComputer(props: Props) {
  return (
    <Laptop {...props}>
      <div className="flex h-full flex-col text-left">
        <Bar host="mesita.ai" />
        <div className="bg-ds-ink text-ds-on-dark relative flex h-12 flex-none items-center justify-between px-5 text-[13px] font-semibold">
          <Wordmark className="h-[19px]" />
          <span className="absolute inset-x-0 flex justify-center gap-1">
            {SITE_MENU.map((name, i) => (
              <span
                key={name}
                className={cn(
                  "rounded-full px-3.5 py-1.5",
                  i === 0 && "bg-white/15",
                )}
              >
                {name}
              </span>
            ))}
          </span>
          <span className="flex items-center gap-4">
            <span>Español</span>
            <span className="bg-ds-tint text-ds-on-tint rounded-full px-4 py-1.5">
              Contact
            </span>
          </span>
        </div>
        <div className="relative min-h-0 flex-1 overflow-hidden">
          {/* The map alone: the picture's left 740px, under its search field. */}
          <Image
            src={SHOT}
            alt=""
            width={1280}
            height={800}
            sizes="1100px"
            className="absolute -top-[264px] left-0 h-[1056px] w-[1690px] max-w-none"
          />
          <div className="bg-ds-paper border-ds-separator absolute inset-y-0 left-0 flex w-[330px] flex-col border-r px-4">
            <span className="border-ds-separator -mx-4 flex h-12 flex-none border-b text-[15px] font-semibold">
              <span className="border-ds-ink -mb-px flex flex-1 items-center justify-center border-b-3">
                Places
              </span>
              <span className="text-ds-muted flex flex-1 items-center justify-center">
                Social
              </span>
            </span>
            <span className="bg-ds-fill text-ds-muted mt-3 mb-1.5 flex h-11 flex-none items-center gap-2 rounded-full pr-1 pl-3.5 text-[14px]">
              <Search className="size-4" />
              <span className="flex-1">Search places</span>
              <span className="bg-ds-paper text-ds-ink flex h-9 items-center gap-1 rounded-full px-3 font-semibold">
                Monterrey
                <ChevronDown className="size-3.5" strokeWidth={2.5} />
              </span>
            </span>
            {PLACES.map(({ name, what, x, y }) => (
              <span
                key={name}
                className="flex h-[76px] flex-none items-center gap-3"
              >
                <span
                  className="size-12 flex-none rounded-xl"
                  style={{
                    backgroundImage: `url(${SHOT})`,
                    backgroundSize: "320px 200px",
                    backgroundPosition: `${-x / 4}px ${-y / 4}px`,
                  }}
                />
                <span className="min-w-0">
                  <span className="block text-[17px] leading-[22px] font-semibold">
                    {name}
                  </span>
                  <span className="text-ds-muted block truncate text-[13px] leading-[18px]">
                    {what}
                  </span>
                </span>
              </span>
            ))}
            <span className="border-ds-separator -mx-4 mt-auto flex h-14 flex-none items-center justify-center gap-2 border-t text-[16px] font-semibold">
              <Plus className="text-ds-pink-700 size-5" strokeWidth={2.5} />
              Add a place
            </span>
          </div>
        </div>
      </div>
    </Laptop>
  );
}

function Screen() {
  return (
    <div className="flex h-full flex-col text-left">
      <Bar host="business.mesita.ai" />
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
          {MENU.map(({ name, Icon, soon }, i) => (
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
              {soon && (
                <span className="ml-auto rounded-full bg-white/10 px-2 text-[11px] leading-[18px]">
                  Soon
                </span>
              )}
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
                    name === "Vouchers" && "bg-ds-paper text-ds-ink",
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
