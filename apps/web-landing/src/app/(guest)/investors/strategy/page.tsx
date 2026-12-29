import { ThesisPage } from "@/components/guest/investors/ThesisPage";
import { titledMetadata } from "@/lib/request-language";

// /investors/strategy (MESITA-8114): the second thesis, how Mesita gets there.

export { lightViewport as viewport } from "@/components/guest/chrome";

export const generateMetadata = titledMetadata("investorsStrategy", {
  alternates: { canonical: "/investors/strategy" },
});

export default function StrategyRoute() {
  return <ThesisPage id="strategy" />;
}
