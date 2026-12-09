import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MesitaLogo } from "@/components/brand/MesitaLogo";
import { BUSINESS_URL, CONSUMER_URL } from "@/components/landing/urls";

// One anchor per section, in page order. `footer.tsx` prints the same list.
export const NAV_LINKS = [
  { href: "/#guests", label: "Guests", key: "guests" },
  { href: "/#restaurants", label: "Restaurants", key: "restaurants" },
  { href: "/#modules", label: "Modules", key: "modules" },
  { href: "/#offers", label: "Offers", key: "offers" },
  { href: "/#pricing", label: "Pricing", key: "pricing" },
] as const;

function Nav() {
  return (
    <>
      <a
        href="#main"
        className="bg-background text-foreground focus-visible:ring-ring sr-only z-40 rounded-full px-4 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus-visible:ring-2"
      >
        Skip to content
      </a>
      <header className="border-border bg-background/85 supports-[backdrop-filter]:bg-background/70 sticky top-0 z-30 w-full border-b backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-3">
          <Link
            href="/"
            className="text-primary"
          >
            <MesitaLogo className="h-7 w-auto" />
          </Link>
          <nav
            aria-label="Primary"
            className="text-muted-foreground hidden items-center gap-7 text-sm md:flex"
          >
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="hover:text-foreground transition"
              >
                {link.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <Button
              asChild
              size="sm"
              variant="ghost"
              className="min-h-9 rounded-full px-3"
            >
              <a href={CONSUMER_URL}>Open Mesita</a>
            </Button>
            <Button asChild size="sm" className="min-h-9 rounded-full">
              <a href={BUSINESS_URL}>
                Claim your place
                <ArrowRight />
              </a>
            </Button>
          </div>
        </div>
        {/* Below md the section links scroll sideways under the header row. */}
        <nav
          aria-label="Sections"
          className="border-border text-muted-foreground flex items-center gap-5 overflow-x-auto border-t px-5 text-sm md:hidden"
        >
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="hover:text-foreground py-2.5 whitespace-nowrap transition"
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </header>
    </>
  );
}

export { Nav };
