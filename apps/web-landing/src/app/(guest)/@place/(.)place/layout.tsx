// EVERY PLACE OPENED FROM A CARD (MESITA-6437; the old guest web's
// @modal/(.)place/layout.tsx). From lg the place sits in the right column,
// which scrolls on its own, while the feed stays in the centre. Below lg each
// screen under here is a PlaceLayer: a full screen over the shell, the bottom
// bar under it, with Back. No slide animation.
export default function PlaceSlotLayout({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full min-h-0 flex-1 flex-col">{children}</div>;
}
