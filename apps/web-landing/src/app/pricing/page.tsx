import type { Metadata } from "next";
import { PRICING_WORDS, PricingPage } from "@/components/landing/pricing-page";
import { isAppLanguage, type AppLanguage } from "@/i18n/language";
import { requestLanguage } from "@/lib/request-language";
import { siteCapabilities } from "@/lib/site-capabilities";

// /pricing (MESITA-6470, MESITA-6696): Standard and Premier. Outside the
// guest web's group, like /terms, so it answers whatever GUEST_WEB says. The
// language is `?lang=en|es-MX` when given (a shareable link; an old pt-BR
// link reads English), else the request's Accept-Language, else English.

type Props = { searchParams: Promise<{ lang?: string | string[] }> };

async function pageLanguage(
  searchParams: Props["searchParams"],
): Promise<AppLanguage> {
  const asked = (await searchParams).lang;
  const one = Array.isArray(asked) ? asked[0] : asked;
  if (one === "pt-BR" || one === "pt") return "en";
  return isAppLanguage(one) ? one : requestLanguage();
}

export async function generateMetadata({
  searchParams,
}: Props): Promise<Metadata> {
  const [lang, on] = await Promise.all([
    pageLanguage(searchParams),
    siteCapabilities(),
  ]);
  const w = PRICING_WORDS[lang];
  return {
    title: w.title,
    description: on.premier ? w.lede : w.ledeNoPremier,
    alternates: { canonical: "/pricing" },
  };
}

export default async function PricingRoute({ searchParams }: Props) {
  const [lang, on] = await Promise.all([
    pageLanguage(searchParams),
    siteCapabilities(),
  ]);
  return <PricingPage lang={lang} premier={on.premier} />;
}
