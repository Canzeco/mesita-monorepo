import type { Metadata } from "next";
import { Inter } from "next/font/google";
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

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={inter.variable}>
      <body>{children}</body>
    </html>
  );
}
