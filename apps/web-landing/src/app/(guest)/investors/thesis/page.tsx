import { ThesisEssay } from "@/components/guest/investors/ThesisEssay";
import { titledMetadata } from "@/lib/request-language";

// /investors/thesis (MESITA-7553, Pato 2026-12-20: "a 1000 words thesis of
// what is mesita"): the long thesis, linked from Our thesis on /investors,
// which must fit one screen and so cannot hold it.

export const generateMetadata = titledMetadata("investorsThesis", {
  alternates: { canonical: "/investors/thesis" },
});

export default function InvestorsThesisRoute() {
  return <ThesisEssay />;
}
