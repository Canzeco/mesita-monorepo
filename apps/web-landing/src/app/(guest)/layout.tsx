import type { ReactNode } from "react";
import type { Viewport } from "next";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { GuestShell } from "@/components/guest/GuestShell";
import { GUEST_THEME_COLOR } from "@/components/guest/chrome";
import { GuestLanguageProvider } from "@/i18n/GuestLanguageProvider";
import { acceptLanguage, isAppLanguage, LANGUAGE_COOKIE } from "@/i18n/language";
import { guestTexts } from "@/i18n/server-texts";
import { goReservationsOpen } from "@/lib/go-site";
import { guestWebOn } from "@/lib/guest-web";

// THE GUEST WEB (MESITA-6431, MESITA-6435): every page in this group sits
// behind GUEST_WEB. Off, each answers 404. On, the page is drawn in the guest frame, in the
// visitor's language (the request's Accept-Language, then the browser's).
//
// Reading the request's headers makes every page here render per request, so
// GUEST_WEB is read at request time; Vercel still binds env vars to a
// deployment, so switching it on or off takes a redeploy.
// `place` is the @place slot (MESITA-6437): a selected place, else nothing.
// The browser's chrome is white, never the menus' wine (MESITA-7155).
// No page zoom on a phone (MESITA-6849): the map zooms, the page does not.
// iOS ignores user-scalable for a pinch; NoPageZoom cancels it there.
export const viewport: Viewport = {
  themeColor: GUEST_THEME_COLOR,
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default async function GuestLayout({ children, place }: { children: ReactNode; place: ReactNode }) {
  if (!guestWebOn()) notFound();
  const device = acceptLanguage((await headers()).get("accept-language"));
  const picked = (await cookies()).get(LANGUAGE_COOKIE)?.value;
  const chosen = isAppLanguage(picked) ? picked : null;
  const [texts, goReserve] = await Promise.all([guestTexts(), goReservationsOpen()]);
  return (
    <GuestLanguageProvider device={device} chosen={chosen} texts={texts}>
      <GuestShell place={place} goReserve={goReserve}>{children}</GuestShell>
    </GuestLanguageProvider>
  );
}
