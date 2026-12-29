import type { ReactNode } from "react";
import { AddPlaceDialog } from "./add/AddPlaceDialog";
import { AppDialogs } from "./app/AppDialogs";
import { BottomBar } from "./BottomBar";
import { NoPageZoom } from "./NoPageZoom";
import { RightColumn } from "./RightColumn";
import { ContactWindow } from "./shell/ContactWindow";
import { TopBar } from "./shell/TopBar";

// THE GUEST WEB'S FRAME (MESITA-6431, MESITA-6435, MESITA-6886): the frame
// every guest page fills.
//
//   lg and up   the top bar (shell/TopBar), then the page under it
//   below lg    one column: the page (each draws its own header), then the
//               bottom bar (Discover · Add · Referrals · Consumers · Businesses)
//   md and up   an open place is a white modal centred over a light dim
//               (overlay/SlideOverShell); below md it is the whole screen
//
// For Consumers, For Businesses and For Investors have a light top bar, at
// every width (MESITA-8114).
//
// It also mounts the modals any page can open: Add a place, the app modals
// and Contact.
// NARROW OR WIDE IS CSS ALONE (the menu at lg 1024px, MESITA-7103; the
// pages' own layouts at md 768px), never a script, so the server's
// first paint is already the right frame.
//
// THE SHELL ROOT DOES NOT WEAR `.guest-web`: the menus, the bar, the headers
// and the place slot do, and each guest page's own wrapper does.
export function GuestShell({
  children,
  place,
}: {
  children: ReactNode;
  place?: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh w-full flex-col" data-guest-shell>
      <TopBar />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-w-0 flex-col pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-0">
          <main id="main" className="flex min-w-0 flex-1 flex-col">
            {children}
          </main>
        </div>
        <RightColumn>{place}</RightColumn>
      </div>
      <BottomBar />
      <AddPlaceDialog />
      <AppDialogs />
      <ContactWindow />
      <NoPageZoom />
    </div>
  );
}
