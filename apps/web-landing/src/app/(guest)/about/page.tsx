import { AboutBody } from "@/components/landing/about-body";
import { landingLang } from "@/components/landing/words";
import { requestLanguage, titledMetadata } from "@/lib/request-language";

// ABOUT (MESITA-6431, MESITA-6435): the landing's sections in the guest web's
// centre column (components/landing/about-body.tsx), in the visitor's
// language: Spanish for es-*, English otherwise (MESITA-6456).

// The title in the request's language (MESITA-6456).
export const generateMetadata = titledMetadata("about", {
  alternates: { canonical: "/about" },
});

export default async function AboutPage() {
  return <AboutBody lang={landingLang(await requestLanguage())} />;
}
