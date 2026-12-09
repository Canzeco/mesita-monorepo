import type { ReactNode } from "react";
import { BottomBar } from "./BottomBar";
import { BrandHeader } from "./BrandHeader";
import { GetAppButton } from "./GetAppButton";
import { RightColumn } from "./RightColumn";
import { SideMenu } from "./SideMenu";

// THE GUEST WEB'S FRAME (MESITA-6431, MESITA-6435): the empty frame every
// guest page fills. New work: the old guest web was a phone frame centred on
// a desktop (MobileFrame.tsx), which this is not.
//
//   lg and up   [ menu 240px | the page | right column 380px ]
//   below lg    one column: the header (wordmark, Get the app), the page,
//               the bottom bar (Home · Search · Sign in · About)
//
// The tablet's icon menu is J10 (MESITA-6442); until then a tablet gets the
// phone's frame.
//
// THE SHELL ROOT DOES NOT WEAR `.guest-web`: the menu, the bar, the header
// and the right column do, and each guest page's centre wrapper does. So
// About, the landing drawn in the centre, keeps its own pink tokens.
export function GuestShell({ children, place }: { children: ReactNode; place?: ReactNode }) {
  return (
    <div
      className="min-h-dvh w-full lg:grid lg:grid-cols-[240px_minmax(0,1fr)_380px]"
      data-guest-shell
    >
      <SideMenu />
      <div className="flex min-w-0 flex-col pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-0">
        <BrandHeader className="lg:hidden">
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
