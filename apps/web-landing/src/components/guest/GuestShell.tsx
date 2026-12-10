import type { ReactNode } from "react";
import { AddPlaceDialog } from "./add/AddPlaceDialog";
import { BottomBar } from "./BottomBar";
import { RightColumn } from "./RightColumn";
import { SideNav } from "./shell/SideNav";

// THE GUEST WEB'S FRAME (MESITA-6431, MESITA-6435, MESITA-6480): the frame
// every guest page fills.
//
//   md and up   the dark side menu (96px of icons over words, shell/SideNav,
//               MESITA-6563, MESITA-6573) down the left, then the page; an open place is a white modal
//               centred over a dark scrim (overlay/SlideOverShell)
//   below md    one column: the page (Home and App draw the phone app's
//               header; Search's map is the page), the bottom bar
//               (Home · Search · App)
//
// The side menu and the tablet's icon rail are gone (MESITA-6480).
// PHONE, TABLET OR DESKTOP IS CSS ALONE (md 768px, lg 1024px), never a
// script, so the server's first paint is already the right frame.
//
// THE SHELL ROOT DOES NOT WEAR `.guest-web`: the menus, the bar, the header
// and the right column do, and each guest page's centre wrapper does. So
// About, the landing drawn in the centre, keeps its own pink tokens.
export function GuestShell({ children, place }: { children: ReactNode; place?: ReactNode }) {
  return (
    <div className="flex min-h-dvh w-full flex-col md:pl-24" data-guest-shell>
      <SideNav />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-w-0 flex-col pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">
          <main id="main" className="flex min-w-0 flex-1 flex-col">
            {children}
          </main>
        </div>
        <RightColumn>{place}</RightColumn>
      </div>
      <BottomBar />
      <AddPlaceDialog />
    </div>
  );
}
