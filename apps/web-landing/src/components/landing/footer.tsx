import Link from "next/link";
import { NAV_LINKS } from "@/components/landing/nav";
import { MesitaLogo } from "@/components/brand/MesitaLogo";
import { LANDING_WORDS, type LandingLang } from "@/components/landing/words";


/** `sectionsAt` is the page the section links point into: `/` for the
 *  landing, `/about` where the guest web draws it (MESITA-6435), so About's
 *  links never leave About. */
function Footer({ sectionsAt = "/", lang = "en" }: { sectionsAt?: string; lang?: LandingLang }) {
  const w = LANDING_WORDS[lang];
  const LEGAL_LINKS = [
    { href: "/pricing", label: w.footer.plans },
    { href: "/terms", label: w.footer.terms },
    { href: "/privacy", label: w.footer.privacy },
  ];
  const sections = NAV_LINKS.map((link) => ({
    ...link,
    label: w.nav[link.key],
    href: link.href.replace(/^\/#/, `${sectionsAt}#`),
  }));
  return (
    <footer className="bg-background">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-5 py-10 md:flex-row md:items-center md:justify-between">
        <Link
          href="/"
          className="text-foreground"
        >
          <MesitaLogo className="h-6 w-auto" />
        </Link>
        <p className="text-muted-foreground text-ds-caption-1">
          {w.footer.tagline}
        </p>
        <nav
          aria-label={w.footer.label}
          className="text-muted-foreground flex flex-wrap items-center gap-4 text-ds-caption-1"
        >
          {[...sections, ...LEGAL_LINKS].map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="hover:text-foreground py-2 transition"
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}

export { Footer };
