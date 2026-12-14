import { CreatePage } from "@/components/guest/create/CreatePage";

// CREATE PAINTS AT ONCE (MESITA-6865, Pato: "takes too long to load"): the
// guest layout reads headers, so every page renders per request and a tap
// waited for the server. The page needs no server data, so its loading
// boundary is the page itself: prefetched, it shows the moment the tab is
// tapped, and the server's copy replaces it unseen.
export default function CreateLoading() {
  return <CreatePage />;
}
