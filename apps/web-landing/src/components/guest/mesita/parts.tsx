"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { Faq } from "../Faq";
import { WRAP } from "../pitch/look";
import { INVESTORS_HREF } from "../routes";
import { openContact } from "../shell/contact";

// WHAT PRODUCTS AND ABOUT SHARE (MESITA-8156, designs/guide-products-about/).

/** An anchor stops under the header. */
export const ANCHOR = "scroll-mt-14 lg:scroll-mt-16";
export const SECTION = cn(
  ANCHOR,
  "flex flex-col items-center overflow-hidden px-4 pt-16 text-center lg:px-8 lg:pt-[120px]",
);
/** A section that ends under its words, not under a screen. */
export const FOOT = "pb-16 lg:pb-[120px]";
export const TITLE =
  "text-[44px] leading-[46px] font-bold tracking-[-0.045em] text-balance lg:text-[80px] lg:leading-[84px]";
export const LINE =
  "mt-4 max-w-[640px] text-[20px] leading-[27px] tracking-[-0.01em] text-balance lg:mt-5 lg:text-[28px] lg:leading-9";

const PINK_LINK =
  "text-ds-tint-text focus-visible:ring-ds-ink rounded-ds-sm inline-flex min-h-11 items-center gap-1 text-[19px] outline-none hover:underline focus-visible:ring-2";

/** Where a product with no button says why. */
export function Capsule({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "bg-ds-fill text-ds-ink inline-flex h-9 items-center rounded-full px-4 text-[15px] leading-5 font-semibold",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** A pink link with an arrow; `onGrey` is the darker pink a grey band needs. */
export function PinkLink({
  href,
  onGrey = false,
  children,
}: {
  href: string;
  onGrey?: boolean;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={cn(PINK_LINK, onGrey && "text-ds-pink-700")}>
      {children}
      <ChevronRight aria-hidden className="size-[17px]" strokeWidth={2.5} />
    </Link>
  );
}

/** The one way to write to us: a place writes to Mesita, an investor gets
 *  the investors' form. */
export function GetInTouch({
  kind,
  className,
}: {
  kind: "general" | "investor";
  className: string;
}) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={() => openContact(kind)}
      className={className}
      data-get-in-touch={kind}
    >
      {t("guest.apps.investors.raise.send")}
    </button>
  );
}

/** The page's questions, its last section. */
export function Questions({ of }: { of: "products" | "about" }) {
  const t = useT();
  return (
    <section
      id="questions"
      className={cn(
        WRAP,
        ANCHOR,
        "max-w-[720px] pt-16 pb-12 lg:max-w-[720px] lg:pt-[120px] lg:pb-24",
      )}
      data-section="questions"
    >
      <h2 className={cn(TITLE, "mb-6 text-center lg:mb-10")}>
        {t("guest.mesita.faq.title")}
      </h2>
      <Faq of={of} />
    </section>
  );
}

const FOOT_LINK =
  "text-ds-muted hover:text-ds-ink focus-visible:ring-ds-ink rounded-ds-sm flex min-h-11 cursor-pointer items-center outline-none focus-visible:ring-2";

/** One line of links at the foot of Products and About. */
export function Footer() {
  const t = useT();
  return (
    <footer
      aria-label={t("guest.mesita.footer.label")}
      className={cn(
        WRAP,
        "border-ds-separator text-ds-muted flex flex-wrap justify-center gap-x-7 border-t py-3 text-[13px]",
      )}
    >
      <Link href={INVESTORS_HREF} className={FOOT_LINK}>
        {t("guest.nav.investors")}
      </Link>
      {(["pricing", "terms", "privacy"] as const).map((key) => (
        <Link key={key} href={`/${key}`} className={FOOT_LINK}>
          {t(`guest.mesita.footer.${key}`)}
        </Link>
      ))}
      <GetInTouch kind="general" className={FOOT_LINK} />
    </footer>
  );
}
