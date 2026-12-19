import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { headers } from "next/headers";
import { I18nProvider } from "@/i18n/I18nProvider";
import { acceptLanguageTags, browserLanguage } from "@/i18n/languages";
import { pageTexts } from "@/i18n/server-texts";
import "./globals.css";

// The body family of assets/brand/brand.json, as --font-body. The page still
// sets its words in system-ui (globals.css): moving it onto Inter is the
// design pass.
const inter = Inter({
  variable: "--font-body",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Mesita Service",
  robots: { index: false, follow: false },
};

// THE WAITER'S LANGUAGE: the browser's, read from this
// request's Accept-Language; no setting, the page has no account.
export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const language = browserLanguage(acceptLanguageTags((await headers()).get("accept-language")));
  const texts = await pageTexts();
  return (
    <html lang={language} className={inter.variable}>
      <body>
        <I18nProvider language={language} texts={texts}>{children}</I18nProvider>
      </body>
    </html>
  );
}
