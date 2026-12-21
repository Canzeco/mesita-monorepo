import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BUSINESS_URL, CONSUMER_URL } from "@/components/landing/urls";
import { LANDING_WORDS, type LandingLang } from "@/components/landing/words";

// The last screen gives each side its own door; the restaurant door leads
// (MESITA-4994).

function Close({ lang = "en" }: { lang?: LandingLang }) {
  const w = LANDING_WORDS[lang];
  const [place, guest] = w.close.doors;
  const DOORS = [
    { ...place!, cta: w.cta.claim, href: BUSINESS_URL, primary: true },
    { ...guest!, cta: w.cta.open, href: CONSUMER_URL, primary: false },
  ];
  return (
    <section className="border-border border-b">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-5 py-20 md:py-24">
        <h2 className="font-display max-w-2xl text-[28px]/[34px] font-semibold tracking-tight md:text-[34px]/[41px]">
          {w.close.title}
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {DOORS.map(({ who, line, cta, href, primary }) => (
            <div
              key={who}
              className={`rounded-ds-xl flex flex-col items-start gap-4 border p-8 md:p-8 ${
                primary ? "bg-hero border-primary/30" : "bg-card border-border"
              }`}
            >
              <p className="font-display text-[22px]/7 font-semibold tracking-tight">
                {who}
              </p>
              <p className="text-muted-foreground text-base leading-relaxed">
                {line}
              </p>
              <Button
                asChild
                size="lg"
                variant={primary ? "default" : "outline"}
                className="mt-2 min-h-11 rounded-full"
              >
                <a href={href}>
                  {cta}
                  <ArrowRight />
                </a>
              </Button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export { Close };
