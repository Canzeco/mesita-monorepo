import { BidSoonPage } from "@/components/guest/bids/BidSoonPage";
import { titledMetadata } from "@/lib/request-language";

// BID CREDITS IS COMING SOON (MESITA-6839, Pato 2026-12-13): bids are not
// live at launch, so a place's Bid Credits opens this page of words on how
// they will work (components/guest/bids/BidSoonPage.tsx), the phone's
// bid-soon screen on the web.

export const generateMetadata = titledMetadata("bids", {
  alternates: { canonical: "/bids" },
});

export default function BidsRoute() {
  return <BidSoonPage />;
}
