import type { Metadata, Viewport } from "next";
import { Fraunces, Inter, Outfit } from "next/font/google";
import { DeploymentWatcher } from "@/components/shell/DeploymentWatcher";
import "./globals.css";
import { word } from "@/i18n/word";

const inter = Inter({
  variable: "--font-body",
  subsets: ["latin"],
  display: "swap",
});

const fraunces = Fraunces({
  variable: "--font-display",
  subsets: ["latin"],
  display: "swap",
  axes: ["opsz"],
});

// The written word "Mesita" (assets/brand/brand.json type.wordmark): Outfit
// 700 as --font-wordmark, set here as in every app of type.wordmark.apps.
// BusinessShell's rail writes the word with it (font-wordmark); only the
// sign-in page (page.tsx) still loads Outfit beside itself, for its 800
// headline.
const outfit = Outfit({
  variable: "--font-wordmark",
  subsets: ["latin"],
  weight: "700",
  display: "swap",
});

export const metadata: Metadata = {
  // "Mesita Business", not the guest app's plain "Mesita" (MESITA-6033), so
  // a console tab never reads the same as a guest-app tab.
  title: { default: "Mesita Business", template: "%s · Mesita Business" },
  get description() { return word("common.label.runYourPlacesMesitaProfileGuests"); },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // No language read here (MESITA-5898): reading cookies in the root layout
  // made every route dynamic. html lang starts English; the (console) layout
  // and PublicI18n set it to the console's language (src/i18n).
  return (
    <html lang="en" className={`${inter.variable} ${fraunces.variable} ${outfit.variable} h-full antialiased`}>
      <body className="bg-background text-foreground min-h-full">
        {children}
        <DeploymentWatcher />
      </body>
    </html>
  );
}
