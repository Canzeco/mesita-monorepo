import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { headers } from "next/headers";
import { I18nProvider } from "@/i18n/I18nProvider";
import { languageOf } from "@/i18n/languages";
import "./globals.css";

// The design system's sans off Apple devices: globals.css sets San Francisco
// first, then this bundled Inter.
const inter = Inter({ variable: "--font-body", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: "Mesita Rewards",
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const language = languageOf((await headers()).get("accept-language"));
  return (
    <html lang={language} className={inter.variable}>
      <body>
        <I18nProvider language={language}>{children}</I18nProvider>
      </body>
    </html>
  );
}
