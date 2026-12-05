import type { Metadata, Viewport } from "next";
import { Fraunces, Inter, Outfit } from "next/font/google";
import { DeploymentWatcher } from "@/components/shell/DeploymentWatcher";
import { I18nProvider } from "@/i18n/I18nProvider";
import { getConsoleLanguage } from "@/i18n/server";
import "./globals.css";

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
  title: { default: "Mesita", template: "%s · Mesita" },
  description: "Run your place's Mesita profile. Guests can upgrade it to Premier.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  viewportFit: "cover",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // MESITA-5825: html lang and the first paint in the console's language
  // (English while `business_language` is off).
  const { enabled, language, choice } = await getConsoleLanguage();
  return (
    <html lang={language} className={`${inter.variable} ${fraunces.variable} ${outfit.variable} h-full antialiased`}>
      <body className="bg-background text-foreground min-h-full">
        <I18nProvider enabled={enabled} language={language} choice={choice}>
          {children}
        </I18nProvider>
        <DeploymentWatcher />
      </body>
    </html>
  );
}
