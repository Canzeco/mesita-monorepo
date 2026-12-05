import type { Metadata, Viewport } from "next";
import { Inter, Outfit } from "next/font/google";
import { headers } from "next/headers";
import "./globals.css";
import { MobileFrame } from "@/components/consumer/MobileFrame";
import { DeploymentWatcher } from "@/components/consumer/DeploymentWatcher";
import { ErrorNotifier } from "@/components/consumer/ErrorNotifier";
import { CallLog } from "@/components/consumer/CallLog";
import { RouteBadge } from "@/components/consumer/RouteBadge";
import { ViewportLock } from "@/components/consumer/ViewportLock";
import { OverlayScrollbars } from "@/components/shared/OverlayScrollbars";
import { SHARE_CARD } from "@/lib/share-app";
import { HEADLINE, VALUE_LINE } from "@/lib/value-line";

const inter = Inter({
  variable: "--font-body",
  subsets: ["latin"],
  display: "swap",
});

// The written word "Mesita" (assets/brand/brand.json type.wordmark): Outfit
// 700 as --font-wordmark, set here as in every app of type.wordmark.apps.
// The components that write the word today still load it beside themselves,
// and those loads preload it where it is drawn; this one sets the variable
// only, so a page without the word fetches no Outfit file (MESITA-5902).
const outfit = Outfit({
  variable: "--font-wordmark",
  subsets: ["latin"],
  weight: "700",
  display: "swap",
  preload: false,
});

// ONE FAMILY (MESITA-4447, Pato: "i don't want different font styles"):
// Inter is the whole app. Fraunces is gone from the screens; only the OG
// share images under app/og load it, as fixed pictures.

// THE KEYBOARD MUST SHRINK THE PAGE, not sit on top of it. `MobileFrame` is
// `h-dvh` with `BottomNav` as a flow child, so anything anchored to the bottom
// — the tab bar, the map's results panel, a sticky footer — lands underneath
// the keyboard the moment the layout viewport stops matching the visible one.
//
// `resizes-content` makes Chrome/Android shrink the layout viewport itself, so
// dvh and bottom-0 stay honest with no JS at all. Safari ignores it, which is
// what `useKeyboardInset` is for; the two compose, they do not double up.
//
// THE SURFACE IS A FIXED FRAME AND IT IS ALWAYS AT 100%. This is a phone-shaped
// visualizer, not a document: every screen is already sized to the viewport by
// `MobileFrame`, so a zoom level other than 1 can only ever crop it. Pinned
// here, it holds on Chrome/Android and on desktop.
//
// iOS Safari has ignored `user-scalable` and `maximum-scale` for PINCH since
// iOS 10 — deliberately, so a page can never take zoom away from a guest who
// needs it. The other two thirds of the lock live where Safari does listen:
// `ViewportLock` refuses Safari's own gesture events, and globals.css floors
// form controls at 16px so focusing a field cannot trigger the auto-zoom that
// caused this (a 14px `text-sm` input zoomed the whole app and left the tab
// row bleeding off both edges).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  minimumScale: 1,
  maximumScale: 1,
  userScalable: false,
  interactiveWidget: "resizes-content",
};

// What the First Stage is (MESITA-2087): the city's catalog, the engines that
// surface a place, and the agent that books it. The copy promises only what
// the app does.
export const metadata: Metadata = {
  metadataBase: new URL("https://mesita.ai"),
  title: {
    default: `Mesita — ${HEADLINE}`,
    template: "%s · Mesita",
  },
  // The cover's words (MESITA-4341): "restaurants, from your phone /
  // payments and rewards" outlived the cover by days.
  description: VALUE_LINE,
  openGraph: {
    title: `Mesita — ${HEADLINE}`,
    description: VALUE_LINE,
    siteName: "Mesita",
    locale: "en_US",
    type: "website",
    // THE MESITA SHARE CARD (MESITA-2639): every shared link without its
    // own unfurls with it. Drawn live at /og/mesita.jpg since MESITA-4341:
    // the terrace photo, the wordmark, the cover's headline and value line
    // (a static JPEG before, still saying "Every table in Monterrey"). A
    // .jpg path, so crawlers reach it past the proxy's matcher; JPEG, under
    // WhatsApp's 300 KB cap.
    images: [
      {
        url: SHARE_CARD.src,
        width: SHARE_CARD.width,
        height: SHARE_CARD.height,
        alt: SHARE_CARD.alt,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `Mesita — ${HEADLINE}`,
    description: VALUE_LINE,
    images: [SHARE_CARD.src],
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const bare = (await headers()).get("x-pathname") ?? "/";
  // /onboard draws its own MobileFrame, so wrapping it here stacked two
  // emulators with two banners (Bugbot, PR #1995). /gift left with the First
  // Stage cut. Sign-in draws inside the phone card (MESITA-2137).
  const preShell = bare === "/" || bare.startsWith("/auth");
  const body = preShell ? <MobileFrame>{children}</MobileFrame> : children;
  // <html lang> is English as served. Inside the shell, while the
  // guest_language flag is on, GuestLanguageProvider sets it to the
  // guest's language before the first paint (MESITA-5734) and back to
  // English when the shell unmounts (MESITA-5899): this root layout reads
  // no profile; the shell's text is already rendered in the language.
  return (
    <html
      lang="en"
      className={`${inter.variable} ${outfit.variable} h-full antialiased`}
      style={{ colorScheme: "light" }}
    >
      <body className="bg-background text-foreground flex h-full flex-col">
        {body}
        {/* The route, printed into the body — the preview panes and
            screenshot harnesses we QA in have no address bar. Mounted at
            the root so it covers every surface, shell and pre-auth alike. */}
        <RouteBadge />
        {/* Under it, every Edge Function call and screen change, timed
            (MESITA-3040). Desktop gutter only, never takes a click. */}
        <CallLog />
        {/* The imperative half of the 100%-only lock: Safari ignores the
            viewport meta for pinch, but it does honour a refused
            gesturestart. See the viewport export above. */}
        <ViewportLock />
        {/* Scrollbars that float over the content (MESITA-4109). */}
        <OverlayScrollbars />
        {/* Self-refresh an open session when a newer production build ships,
            so merged changes actually appear without a manual hard reload. */}
        <DeploymentWatcher />
        {/* Any error nothing caught is said as a notification (MESITA-3021). */}
        <ErrorNotifier />
        {/* The consumer shell mounts its own <Toaster /> (see
            src/components/consumer/Toaster.tsx + src/lib/toast.ts) so the
            toaster surfaces inside the mobile-frame stacking context,
            above the bottom nav. No root-level toaster is needed. */}
      </body>
    </html>
  );
}
