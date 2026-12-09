import type { Metadata } from "next";
import { Inter, Outfit } from "next/font/google";
import "./globals.css";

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
  "Mesita is the app for going out. Find a place, book a table, save by paying ahead. Restaurants: get found and paid before the meal. Launching in Monterrey.";

export const metadata: Metadata = {
  metadataBase: new URL("https://mesita.ai"),
  title: {
    default: "Mesita — the app for going out",
    template: "%s · Mesita",
  },
  description: DESCRIPTION,
  // The home page's own canonical; /terms and /privacy set theirs.
  alternates: { canonical: "/" },
  openGraph: {
    title: "Mesita — the app for going out",
    description: DESCRIPTION,
    siteName: "Mesita",
    locale: "en_US",
    type: "website",
    url: "https://mesita.ai",
  },
  twitter: {
    card: "summary_large_image",
    title: "Mesita — the app for going out",
    description: DESCRIPTION,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${outfit.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
