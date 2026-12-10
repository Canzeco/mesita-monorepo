import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SolutionList } from "@/components/landing/solution-list";
import { LANDING_WORDS, type LandingLang } from "@/components/landing/words";
import { numberWord } from "@/lib/number-word";
import { CONSUMER_URL } from "@/components/landing/urls";

// 🦚 Core § 3, Consumer Solutions (MESITA-4994).
function Guests({ lang = "en" }: { lang?: LandingLang }) {
  const w = LANDING_WORDS[lang];
  const items = w.solutions.guests;
  return (
    <section id="guests" className="border-border scroll-mt-16 border-b">
      <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-10 px-5 py-20 md:grid-cols-[2fr_3fr] md:gap-14 md:py-24">
        <div className="flex flex-col gap-5 md:sticky md:top-24 md:self-start">
          <p className="text-secondary text-xs font-semibold tracking-[0.18em] uppercase">
            {w.guests.eyebrow}
          </p>
          <h2 className="font-display text-3xl font-semibold tracking-tight md:text-4xl">
            {w.guests.title}
          </h2>
          <p className="text-muted-foreground text-base leading-relaxed">
            {w.guests.count(numberWord(items.length, lang))}
          </p>
          <Button
            asChild
            size="lg"
            variant="outline"
            className="min-h-11 self-start rounded-full"
          >
            <a href={CONSUMER_URL}>
              {w.cta.open}
              <ArrowRight />
            </a>
          </Button>
        </div>
        <SolutionList items={items} />
      </div>
    </section>
  );
}

export { Guests };
