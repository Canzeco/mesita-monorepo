import { MesitaPage } from "@/components/guest/mesita/MesitaPage";
import { titledMetadata } from "@/lib/request-language";

// /mesita (MESITA-8123): what Mesita is, its investors and the questions.
// /investors and /investors/questions land on its sections (next.config.ts).

export const generateMetadata = titledMetadata("mesita", {
  alternates: { canonical: "/mesita" },
});

export default function MesitaRoute() {
  return <MesitaPage />;
}
