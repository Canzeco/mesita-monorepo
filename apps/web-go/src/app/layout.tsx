import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { headers } from "next/headers";
import { Frame } from "@/components/Frame";
import { I18nProvider } from "@/i18n/I18nProvider";
import { LANGUAGE_HEADER, languageFromTag } from "@/i18n/languages";
import { pageTexts } from "@/i18n/server-texts";
import "./globals.css";

// The design system's sans off Apple devices: globals.css sets San Francisco
// first, then this bundled Inter.
const inter = Inter({ variable: "--font-body", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: "Mesita Go",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#ffffff" };

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const language = languageFromTag((await headers()).get(LANGUAGE_HEADER)) ?? "en";
  return (
    <html lang={language} className={inter.variable}>
      <body>
        <I18nProvider language={language} texts={await pageTexts()}>
          <Frame language={language}>{children}</Frame>
        </I18nProvider>
      </body>
    </html>
  );
}
