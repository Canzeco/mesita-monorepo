import { CreatePage } from "@/components/guest/create/CreatePage";
import { titledMetadata } from "@/lib/request-language";

// CREATE (MESITA-6706, Pato 2026-12-11: "Create (add a place, but create
// sounds better, its a big searchbar to write name and add it of place)"):
// the side menu's first row. One big field for a place's name; going on
// opens the one Add a place dialog with what was typed
// (components/guest/create/CreatePage.tsx).

export const generateMetadata = titledMetadata("create", {
  alternates: { canonical: "/create" },
});

export default function CreateRoute() {
  return <CreatePage />;
}
