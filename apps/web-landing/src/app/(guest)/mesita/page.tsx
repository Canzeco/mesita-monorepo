import { MesitaPage } from "@/components/guest/mesita/MesitaPage";
import { titledMetadata } from "@/lib/request-language";

// /mesita (MESITA-8123): what Mesita is, for consumers, businesses and
// investors, and the questions. It replaced /consumer-app, /business-portal,
// /investors and /investors/questions, which land on its sections
// (next.config.ts, app/consumer-app/route.ts).

export { lightViewport as viewport } from "@/components/guest/chrome";

export const generateMetadata = titledMetadata("mesita", {
  alternates: { canonical: "/mesita" },
});

export default function MesitaRoute() {
  return <MesitaPage />;
}
