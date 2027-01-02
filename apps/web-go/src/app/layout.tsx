import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { Frame } from "@/components/Frame";
import { I18nProvider } from "@/i18n/I18nProvider";
import { pageLanguage } from "@/lib/page-language";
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
  const language = await pageLanguage();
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
