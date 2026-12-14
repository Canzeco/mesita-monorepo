"use client";

import Image from "next/image";
import Link from "next/link";
import { Globe } from "lucide-react";
import type { ReactNode } from "react";
import { useT } from "@/i18n/useT";
import {
  APP_STORE_URL,
  BUSINESS_APP_STORE_URL,
  BUSINESS_PLAY_STORE_URL,
  PLAY_STORE_URL,
} from "@/lib/app-stores";
import { openAppDialog } from "./app/open-app-dialogs";
import { PhoneMesitaHeader } from "./BrandHeader";

// /app ON A PHONE (MESITA-6850, Pato 2026-12-13: "the app view must contain
// the two, consumer on top and business below"; he picked mock A): two photo
// cards that share the screen between the Mesita header and the bottom bar.
// Mesita on top (its title, what it does, where), Mesita Business below.
// Each button wears its platform's mark (Pato: "use icon for app store and
// for android"); Business has three, iPhone · Android · Web. A store button
// links its store once its address is set (lib/app-stores.ts); until then it
// opens the Get the app modal. Web is always business.mesita.ai.

const BUSINESS_WEB = "https://business.mesita.ai";

/** The title, all white (MESITA-6862, Pato: "keep all the text white, its
 *  cleaner"); the catalogs may still star words, which drop here. */
export function Accent({ text }: { text: string }) {
  return <>{text.replaceAll("*", "")}</>;
}

function AppleMark() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-[18px] shrink-0" fill="currentColor">
      <path d="M16.37 12.6c-.02-2.2 1.8-3.27 1.88-3.32-1.03-1.5-2.62-1.7-3.18-1.73-1.35-.14-2.64.8-3.33.8-.69 0-1.74-.78-2.87-.76-1.47.02-2.83.86-3.59 2.18-1.53 2.66-.39 6.6 1.1 8.75.73 1.05 1.6 2.24 2.73 2.2 1.1-.05 1.51-.71 2.84-.71 1.32 0 1.7.71 2.86.69 1.18-.02 1.93-1.07 2.65-2.13.84-1.22 1.18-2.4 1.2-2.47-.03-.01-2.3-.88-2.33-3.5zM14.2 6.13c.6-.73 1.01-1.75.9-2.76-.87.03-1.92.58-2.54 1.31-.56.65-1.05 1.68-.92 2.68.97.07 1.96-.5 2.56-1.23z" />
    </svg>
  );
}

function AndroidMark() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-[18px] shrink-0" fill="currentColor">
      <path d="M17.6 9.48 19.44 6.3a.38.38 0 0 0-.66-.38l-1.86 3.22a11.4 11.4 0 0 0-9.84 0L5.22 5.92a.38.38 0 0 0-.66.38L6.4 9.48A10.8 10.8 0 0 0 1 18h22a10.8 10.8 0 0 0-5.4-8.52zM7 15.25a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5zm10 0a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5z" />
    </svg>
  );
}

// Black, a white border, white words (MESITA-6866, Pato: "black background
// but with white border and white text").
const BUTTON =
  "flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-full border-[1.5px] border-white bg-black px-2 text-[14px] font-bold whitespace-nowrap text-white transition outline-none active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black";

function Get({ href, icon, label }: { href: string | null; icon: ReactNode; label: string }) {
  const inner = (
    <>
      {icon}
      <span className="truncate">{label}</span>
    </>
  );
  return href ? (
    <a href={href} className={BUTTON} data-store-button>
      {inner}
    </a>
  ) : (
    <button type="button" onClick={() => openAppDialog("app")} className={BUTTON} data-store-button>
      {inner}
    </button>
  );
}

function Card({
  photo,
  photoPosition = "object-center",
  audience,
  audienceColor,
  title,
  children,
  line,
  buttons,
  data,
}: {
  photo: string;
  photoPosition?: string;
  audience: string;
  /** The pill: wine for Consumers, blue for Business (MESITA-6864). */
  audienceColor: string;
  title: ReactNode;
  children?: ReactNode;
  line?: string;
  buttons: ReactNode;
  data: string;
}) {
  return (
    <section
      className="relative isolate flex min-h-[300px] flex-1 flex-col justify-end overflow-hidden rounded-[20px] bg-[#141414] p-5 text-white"
      {...{ [data]: true }}
    >
      <Image src={photo} alt="" fill sizes="100vw" className={`-z-20 object-cover ${photoPosition}`} />
      <div
        aria-hidden
        className="absolute inset-0 -z-10 bg-[linear-gradient(to_top,rgba(0,0,0,0.94),rgba(0,0,0,0.78)_40%,rgba(0,0,0,0.25)_68%,rgba(0,0,0,0)_85%)]"
      />
      {/* CLEANER TYPE (MESITA-6854, Pato: "try better design of text"):
          a small tracked label, the title, one balanced line, then where. */}
      {/* WHO IT IS FOR (MESITA-6856, Pato: "it must be clearer that one is
          for businesses and one is for consumers"): a bold pill with the side
          menu's icon, white for consumers, wine for businesses, the app's
          name beside it. */}
      <div className="flex items-center">
        {/* THE LOGO LABEL (MESITA-6862, Pato: "Logo Mesita for Consumers,
            Logo Mesita for Business"): the Mesita mark, then the words,
            white on glass. */}
        <span className={`inline-flex h-9 items-center gap-2 rounded-full py-1 pr-3.5 pl-1.5 text-[15px] font-bold ${audienceColor}`}>
          <span className="flex size-6 items-center justify-center">
            <Image src="/brand/mark-white.svg" alt="" width={16} height={16} className="size-4" />
          </span>
          {audience}
        </span>
      </div>
      <h2 className="mt-3 text-[28px] leading-[1.05] font-extrabold tracking-[-0.045em] text-balance">
        {title}
      </h2>
      {line ? <p className="mt-1.5 text-[15px] font-semibold text-white/85">{line}</p> : null}
      {children}
      <div className="mt-4 flex gap-2 [&>*]:flex-1">{buttons}</div>
    </section>
  );
}

export function PhoneApps() {
  const t = useT();
  const iphone = t("guest.apps.platform.iphone");
  const android = t("guest.apps.platform.android");
  return (
    <div
      className="guest-web flex min-h-[calc(100dvh-4.5rem-env(safe-area-inset-bottom))] flex-col bg-white md:hidden"
      data-phone-apps
    >
      <PhoneMesitaHeader />
      <div className="flex flex-1 flex-col gap-2 p-2">
      <Card
        photo="/guest/consumers.webp"
        audience={t("guest.apps.forConsumers")}
        audienceColor="bg-[#940543]" // Mesita wine (MESITA-6876, Pato: "use color here"; black in MESITA-6866)
        // One sentence, no perks (MESITA-6858, Pato: "don't mention the
        // perks there").
        title={<Accent text={t("guest.apps.consumerLine")} />}
        // The slogan, then where (MESITA-6868, Pato: "Discover more and pay
        // less." with a small line naming the places).
        line={t("guest.apps.consumerWhere")}
        buttons={
          <>
            <Get href={APP_STORE_URL} icon={<AppleMark />} label={iphone} />
            <Get href={PLAY_STORE_URL} icon={<AndroidMark />} label={android} />
          </>
        }
        data="data-phone-app-consumer"
      >

      </Card>
      <Card
        // A happy chef-owner in his restaurant, a wide photo (MESITA-6855; wide
        // since MESITA-6865, so a wide card shows him whole, not his face).
        photo="/guest/business-owner-wide.webp"
        photoPosition="object-[72%_30%]"
        audience={t("guest.apps.forBusinesses")}
        audienceColor="bg-[#2563eb]"
        title={<Accent text={t("guest.apps.businessLine")} />}
        buttons={
          <>
            <Get href={BUSINESS_APP_STORE_URL} icon={<AppleMark />} label={iphone} />
            <Get href={BUSINESS_PLAY_STORE_URL} icon={<AndroidMark />} label={android} />
            <a href={BUSINESS_WEB} className={BUTTON}>
              <Globe aria-hidden className="size-[18px] shrink-0" strokeWidth={2.2} />
              <span className="truncate">{t("guest.apps.platform.web")}</span>
            </a>
          </>
        }
        data="data-phone-app-business"
      />
        {/* Terms and Privacy, small under the cards (the side menu holds
            them from md). */}
        <nav aria-label={t("guest.apps.mesita")} className="flex justify-center gap-5">
          {(["terms", "privacy"] as const).map((page) => (
            <Link
              key={page}
              href={`/${page}`}
              className="flex min-h-11 items-center text-[13px] text-[#666666] outline-none hover:text-[#141414] focus-visible:ring-2 focus-visible:ring-[#141414]"
            >
              {t(`guest.apps.${page}`)}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
