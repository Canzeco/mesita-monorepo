import { InvestorQuestionsPage } from "@/components/guest/investors/InvestorQuestionsPage";
import { titledMetadata } from "@/lib/request-language";

// /investors/questions (MESITA-8114): the investors' frequently asked questions.

export { lightViewport as viewport } from "@/components/guest/chrome";

export const generateMetadata = titledMetadata("investorsQuestions", {
  alternates: { canonical: "/investors/questions" },
});

export default function QuestionsRoute() {
  return <InvestorQuestionsPage />;
}
