"use client";

import Image from "next/image";
import { Outfit } from "next/font/google";
import { MesitaBetaTag } from "@/components/brand/MesitaBetaTag";
import { MesitaMark } from "@/components/brand/MesitaMark";
import { VALUE_LINE } from "@/lib/value-line";

// The sign-in screen, QUIET and FULL BLEED (Pato, MESITA-4309 "Cover" mock
// A; MESITA-4317 "Make this far cleaner"): one surface, no white panel and
// no sheet. The terrace photo fills the screen with the wordmark at its
// top; on the photo's solid dark foot sit the headline, one line, then the
// caller's children (the ways in: the phone field and its green button,
// Apple and Google) and a quiet terms line. The default line is the value
// in one sentence (VALUE_LINE); the Pay QR and gift doors pass their own.
// The form is on the page from the start (MESITA-4286): nothing opens over
// the photo, and the shell's bar stays under it.
//
// Only the column scrolls, the photo stays put, so the keyboard never hides
// the field. It fills the MobileFrame card (flex-1, absolute layers), the
// same on a phone and in the desktop visualizer; the keyboard shrinks the
// frame (--kb), which keeps the form above it.
//
// The name is the mark plus "Mesita" in Outfit 700, as the app's header
// writes it (ModeTabs), not the lockup's lowercase "mesita." (MESITA-3653).
const wordmarkFont = Outfit({ subsets: ["latin"], weight: "700" });

export { VALUE_LINE };

export function CoverAuthLayout({
  headline,
  title,
  subtitle,
  children,
  footer,
}: {
  headline: React.ReactNode;
  /** The line under the headline (the Pay QR door names its place). */
  title?: React.ReactNode;
  /** The line when there is no title. */
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const line = title ?? subtitle ?? VALUE_LINE;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#0a0a0a] text-white">
      {/* The photo stays put behind the column; only the column scrolls. */}
      <Image
        src="/auth/terrace.jpg"
        alt=""
        fill
        priority
        sizes="(min-width: 768px) 30rem, 100vw"
        // The photo shows as it is: no blur (MESITA-3746).
        className="object-cover object-[center_32%]"
      />
      {/* Legibility: a light veil at the top for the wordmark, clear
          through the faces and the mountain, then SOLID BLACK under the
          headline and the form (MESITA-5298, Pato: "that looks super
          dirty"): the controls sit on a flat band, never on faces. A 72–90%
          fade let the photo show through the buttons before. */}
      <div
        aria-hidden
        className="absolute inset-0 bg-[linear-gradient(to_bottom,rgb(0_0_0/0.42)_0%,transparent_20%,transparent_30%,#0a0a0a_52%,#0a0a0a_100%)]"
      />

      <div className="scrollbar-thin-dark relative flex min-h-0 flex-1 flex-col overflow-y-auto">
        <span className="flex shrink-0 items-center gap-2 self-start p-5 select-none">
          <MesitaMark className="h-7 w-7" />
          {/* The generated Beta tag inside the word's span (MESITA-5739): a
              screen reader hears "Mesita Beta". */}
          <span
            className={`${wordmarkFont.className} text-2xl leading-none tracking-[-0.03em] whitespace-nowrap`}
          >
            <span aria-hidden="true">
              Mesita
              <MesitaBetaTag />
            </span>
            <span className="sr-only">Mesita Beta</span>
          </span>
        </span>

        <section className="mt-auto shrink-0 px-5 pt-16 pb-6">
          <h1 className="text-[2rem] leading-[1.04] font-semibold tracking-[-0.02em] text-balance">
            {headline}
          </h1>
          <p className="mt-2 text-base leading-snug text-white/70">{line}</p>
          <div className="mt-6">{children}</div>
          {footer && (
            <p className="mt-4 text-center text-xs leading-relaxed text-white/55">
              {footer}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
