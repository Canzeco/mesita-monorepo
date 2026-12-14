import { CreatePage } from "@/components/guest/create/CreatePage";
import { titledMetadata } from "@/lib/request-language";

// ADD (MESITA-6706, Pato 2026-12-11; renamed from Create in MESITA-6890,
// Pato 2026-12-13: "the word add is cleaner"; the route id stays "create"). One big field for a place's name; going on
// opens the one Add a place dialog with what was typed
// (components/guest/create/CreatePage.tsx).

export const generateMetadata = titledMetadata("create", {
  alternates: { canonical: "/add" },
});

export default function CreateRoute() {
  return <CreatePage />;
}
