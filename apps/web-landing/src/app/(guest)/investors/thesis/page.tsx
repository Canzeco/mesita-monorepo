import { ThesisPage } from "@/components/guest/investors/ThesisPage";
import { titledMetadata } from "@/lib/request-language";

// /investors/thesis (MESITA-7553): the first thesis, why prepayments.


export const generateMetadata = titledMetadata("investorsThesis", {
  alternates: { canonical: "/investors/thesis" },
});

export default function ThesisRoute() {
  return <ThesisPage id="thesis" />;
}
