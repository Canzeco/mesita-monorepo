import type { Metadata } from "next";
import { Inter, Outfit } from "next/font/google";
import "./globals.css";
import { say } from "@/i18n/say";
import { guestTexts } from "@/i18n/server-texts";
import { guestWebOn } from "@/lib/guest-web";
import { requestLanguage } from "@/lib/request-language";
import { SITE_URL } from "@/lib/site";

const inter = Inter({
  variable: "--font-body",
  // One family, Inter, headings included (Pato 2026-11-19; MESITA-4994).
  subsets: ["latin"],
  display: "swap",
});

// The written word "Mesita" (assets/brand/brand.json type.wordmark): Outfit
// 700 as --font-wordmark, for the guest web's menu and phone header
// (MESITA-6435). Not preloaded: the landing at / never draws it.
const outfit = Outfit({
  variable: "--font-wordmark",
  subsets: ["latin"],
  weight: "700",
  display: "swap",
  preload: false,
});

const DESCRIPTION =
  "Mesita: enjoy more and pay less. Find a place, book a table, and get extra to spend by paying ahead. Restaurants: get found and paid before the meal. Launching in Monterrey.";

const METADATA: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Mesita — enjoy more and pay less",
    template: "%s · Mesita",
  },
  description: DESCRIPTION,
  // The home page's own canonical; /terms and /privacy set theirs.
  alternates: { canonical: "/" },
  openGraph: {
    title: "Mesita — enjoy more and pay less",
    description: DESCRIPTION,
    siteName: "Mesita",
    locale: "en_US",
    type: "website",
    url: SITE_URL,
  },
  twitter: {
    card: "summary_large_image",
    title: "Mesita — enjoy more and pay less",
    description: DESCRIPTION,
  },
};

// IN THE GUEST'S LANGUAGE (MESITA-6456): with GUEST_WEB on, <html lang>
// and the default title and description follow the request's
// Accept-Language, as the guest pages' words do, from the catalog. Off, nothing reads the
// request, so the pages outside the guest group stay static and English. The share card
// (openGraph, twitter) stays English: a crawler reads it.
export async function generateMetadata(): Promise<Metadata> {
  if (!guestWebOn()) return METADATA;
  const lang = await requestLanguage();
  await guestTexts();
  return {
    ...METADATA,
    title: { default: say("guest.title.site", undefined, lang), template: "%s · Mesita" },
    description: say("guest.title.description", undefined, lang),
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const lang = guestWebOn() ? await requestLanguage() : "en";
  return (
    <html lang={lang} className={`${inter.variable} ${outfit.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
