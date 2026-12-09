import type { Metadata } from "next";
import { PRICING_WORDS, PricingPage } from "@/components/landing/pricing-page";
import { isAppLanguage, type AppLanguage } from "@/i18n/language";
import { requestLanguage } from "@/lib/request-language";

// /pricing (MESITA-6470): Standard, Premier Pro, Premier Max. Outside the
// guest web's group, like /terms, so it answers whatever GUEST_WEB says. The
// language is `?lang=en|es-MX|pt-BR` when given (a shareable link), else
// the request's Accept-Language, else English.

type Props = { searchParams: Promise<{ lang?: string | string[] }> };

async function pageLanguage(
  searchParams: Props["searchParams"],
): Promise<AppLanguage> {
  const asked = (await searchParams).lang;
  const one = Array.isArray(asked) ? asked[0] : asked;
  return isAppLanguage(one) ? one : requestLanguage();
}

export async function generateMetadata({
  searchParams,
}: Props): Promise<Metadata> {
  const w = PRICING_WORDS[await pageLanguage(searchParams)];
  return {
    title: w.title,
    description: w.lede,
    alternates: { canonical: "/pricing" },
  };
}

export default async function PricingRoute({ searchParams }: Props) {
  return <PricingPage lang={await pageLanguage(searchParams)} />;
}
