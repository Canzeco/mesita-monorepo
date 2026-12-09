import type { ReactNode } from "react";
import { BottomBar } from "./BottomBar";
import { BrandHeader } from "./BrandHeader";
import { GetAppButton } from "./GetAppButton";
import { RightColumn } from "./RightColumn";
import { SideMenu } from "./SideMenu";
import { IconRail } from "./shell/IconRail";

// THE GUEST WEB'S FRAME (MESITA-6431, MESITA-6435): the empty frame every
// guest page fills. New work: the old guest web was a phone frame centred on
// a desktop (MobileFrame.tsx), which this is not.
//
//   lg and up   [ menu 240px | the page | right column 380px ]; with no
//               place selected the right column is gone and the page takes
//               its width (MESITA-6480: `has-[[data-right-idle]]`)
//   md to lg    [ icon rail 72px | the page ]; a place slides over the page
//               (MESITA-6442: shell/IconRail, overlay/SlideOverShell)
//   below md    one column: the header (wordmark, Get the app), the page,
//               the bottom bar (Home · Search · Sign in · About)
//
// PHONE, TABLET OR DESKTOP IS CSS ALONE (md 768px, lg 1024px), never a
// script, so the server's first paint is already the right frame.
//
// THE SHELL ROOT DOES NOT WEAR `.guest-web`: the menu, the bar, the header
// and the right column do, and each guest page's centre wrapper does. So
// About, the landing drawn in the centre, keeps its own pink tokens.
export function GuestShell({ children, place }: { children: ReactNode; place?: ReactNode }) {
  return (
    <div
      className="min-h-dvh w-full md:grid md:grid-cols-[72px_minmax(0,1fr)] lg:grid-cols-[240px_minmax(0,1fr)_380px] lg:has-[[data-right-idle]]:grid-cols-[240px_minmax(0,1fr)]"
      data-guest-shell
    >
      <SideMenu />
      <IconRail />
      <div className="flex min-w-0 flex-col pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:col-start-2 md:row-start-1 md:pb-0">
        <BrandHeader className="md:hidden">
          <GetAppButton variant="header" />
        </BrandHeader>
        <main id="main" className="flex min-w-0 flex-1 flex-col">
          {children}
        </main>
      </div>
      <RightColumn>{place}</RightColumn>
      <BottomBar />
    </div>
  );
}
