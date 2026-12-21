import {
  ArrowRight,
  BadgeCheck,
  CalendarCheck,
  MapPin,
  Star,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BUSINESS_URL, CONSUMER_URL } from "@/components/landing/urls";
import { LANDING_WORDS, type LandingLang } from "@/components/landing/words";

// The hero is 🦚 Core § 1 (MESITA-4994): what Mesita is, then how the catalog
// works. Claim your place leads; Open Mesita is the quieter second.
// It sells both sides in one viewport: the guest's promise on the left,
// one place profile on the right with a chip from each side of Mesita on it
// (a guest's confirmed booking, the place's Premier mark). The card is drawn
// in code, never a screenshot, so it cannot go stale inside an image.
function Hero({ lang = "en" }: { lang?: LandingLang }) {
  const w = LANDING_WORDS[lang];
  const h = w.hero;
  return (
    <section className="bg-hero relative overflow-hidden">
      <div className="mx-auto grid w-full max-w-6xl grid-cols-1 items-center gap-14 px-5 pt-14 pb-20 md:grid-cols-[1.1fr_1fr] md:pt-24 md:pb-28">
        <div className="flex flex-col items-start gap-6">
          <Badge
            variant="outline"
            className="bg-background/70 text-muted-foreground rounded-full px-3 py-1 text-[12px]/4 font-medium backdrop-blur"
          >
            <span
              className="bg-primary inline-block h-1.5 w-1.5 rounded-full"
              aria-hidden
            />
            {h.badge}
          </Badge>

          <h1 className="font-display text-[44px] leading-[1.02] font-semibold tracking-tight md:text-[56px]">
            {h.titleA}
            <br />
            <span className="text-primary">{h.titleB}</span>
          </h1>

          <p className="text-muted-foreground max-w-xl text-[17px] leading-relaxed md:text-xl">
            {h.lede}
          </p>

          <p className="text-muted-foreground max-w-xl text-[15px] leading-relaxed">
            {h.catalog}
          </p>

          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <Button asChild size="lg" className="min-h-11 rounded-full">
              <a href={BUSINESS_URL}>
                {w.cta.claim}
                <ArrowRight />
              </a>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="bg-background/60 min-h-11 rounded-full"
            >
              <a href={CONSUMER_URL}>{w.cta.open}</a>
            </Button>
          </div>
        </div>

        <div className="relative mx-auto w-full max-w-sm" aria-hidden>
          <div className="border-border bg-card shadow-ds-card rounded-ds-xl overflow-hidden border">
            <div className="bg-pink-gradient flex aspect-[4/3] items-center justify-center text-[56px]/[60px]">
              🌮
            </div>
            <div className="flex flex-col gap-3 p-5">
              <div className="flex items-center gap-2">
                <p className="font-display text-xl font-semibold tracking-tight">
                  Cantina La Mesita
                </p>
                <BadgeCheck className="text-primary h-5 w-5" />
              </div>
              <div className="text-muted-foreground flex items-center gap-3 text-[13px]">
                <span className="inline-flex items-center gap-1">
                  <Star className="fill-primary text-primary h-3.5 w-3.5" />
                  4.7
                </span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" />
                  1.2 km
                </span>
                <span>{h.openUntil}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {h.families.map((f) => (
                  <span
                    key={f}
                    className="bg-primary/10 text-secondary rounded-full px-3 py-1 text-[12px]/4 font-medium"
                  >
                    {f}
                  </span>
                ))}
              </div>
              <div className="mt-1 grid grid-cols-2 gap-2">
                <span className="bg-primary text-primary-foreground rounded-full py-3 text-center text-[15px]/5 font-semibold">
                  Reserve
                </span>
                <span className="border-border text-muted-foreground rounded-full border py-3 text-center text-[15px]/5 font-medium">
                  Prepay
                </span>
              </div>
            </div>
          </div>

          <span className="border-border/60 bg-background/90 rounded-ds-xl shadow-ds-float absolute -top-4 -left-4 flex items-center gap-2 border px-4 py-2 backdrop-blur-md md:-left-10">
            <CalendarCheck className="text-confirmed h-4 w-4" />
            <span className="text-[13px] leading-tight font-semibold">
              {h.table}
              <span className="text-confirmed block text-[11px] font-medium">
                {h.confirmed}
              </span>
            </span>
          </span>
          <span className="border-border/60 bg-background/90 rounded-ds-xl shadow-ds-float absolute -right-3 bottom-24 flex items-center gap-2 border px-4 py-2 backdrop-blur-md md:-right-10">
            <span className="bg-pink-gradient text-ds-on-dark flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold">
              Ad
            </span>
            <span className="text-[13px] leading-tight font-semibold">
              {h.premierTag}
              <span className="text-muted-foreground block text-[11px] font-medium">
                {h.highest}
              </span>
            </span>
          </span>
        </div>
      </div>
    </section>
  );
}

export { Hero };
