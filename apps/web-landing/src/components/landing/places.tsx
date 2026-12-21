import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SolutionList } from "@/components/landing/solution-list";
import { LANDING_WORDS, type LandingLang } from "@/components/landing/words";
import { BUSINESS_URL } from "@/components/landing/urls";

// 🦚 Core § 3, Restaurant Solutions (MESITA-4994). The profile is the door; nobody from
// Mesita has to be in the room.
function Places({ lang = "en" }: { lang?: LandingLang }) {
  const w = LANDING_WORDS[lang];
  return (
    <section id="restaurants" className="border-border scroll-mt-16 border-b">
      <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-10 px-5 py-20 md:grid-cols-[2fr_3fr] md:gap-14 md:py-24">
        <div className="flex flex-col gap-5 md:sticky md:top-24 md:self-start">
          <p className="text-secondary text-[12px]/4 font-semibold tracking-[0.18em] uppercase">
            {w.places.eyebrow}
          </p>
          <h2 className="font-display text-[28px]/[34px] font-semibold tracking-tight md:text-[34px]/[41px]">
            {w.places.title}
          </h2>
          {/* The restaurant pitch in one line, Pato's (MESITA-4604). */}
          <p className="text-foreground text-base leading-relaxed font-medium">
            {w.places.pitch}
          </p>
          <p className="text-muted-foreground text-base leading-relaxed">
            {w.places.line}
          </p>
          <Button
            asChild
            size="lg"
            className="min-h-11 self-start rounded-full"
          >
            <a href={BUSINESS_URL}>
              {w.cta.claim}
              <ArrowRight />
            </a>
          </Button>
        </div>
        <SolutionList items={w.solutions.places} />
      </div>
    </section>
  );
}

export { Places };
