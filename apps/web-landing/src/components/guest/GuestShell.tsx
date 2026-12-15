import type { ReactNode } from "react";
import { AddPlaceDialog } from "./add/AddPlaceDialog";
import { AppDialogs } from "./app/AppDialogs";
import { BidSoonDialog } from "./bids/BidSoonDialog";
import { BottomBar } from "./BottomBar";
import { NoPageZoom } from "./NoPageZoom";
import { RightColumn } from "./RightColumn";
import { SideBar } from "./shell/SideBar";

// THE GUEST WEB'S FRAME (MESITA-6431, MESITA-6435, MESITA-6886): the frame
// every guest page fills.
//
//   md and up   the wine side bar at the left (shell/SideBar), then the
//               page beside it; an open place is a white modal
//               centred over a light dim (overlay/SlideOverShell)
//   below md    one column: the page (each draws its own header), then the
//               bottom bar (Discover · Add · Referrals · Consumers · Businesses)
//
// It also mounts the modals any page can open: Add a place, the app modals
// and Bid Credits' Coming soon.
// PHONE OR WIDE IS CSS ALONE (md 768px), never a script, so the server's
// first paint is already the right frame.
//
// THE SHELL ROOT DOES NOT WEAR `.guest-web`: the menus, the bar, the headers
// and the place slot do, and each guest page's own wrapper does.
export function GuestShell({ children, place }: { children: ReactNode; place?: ReactNode }) {
  return (
    <div className="flex min-h-dvh w-full flex-col md:flex-row" data-guest-shell>
      <SideBar />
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
      <AppDialogs />
      <BidSoonDialog />
      <NoPageZoom />
    </div>
  );
}
