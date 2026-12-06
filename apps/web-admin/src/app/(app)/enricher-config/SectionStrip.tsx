"use client";

import { useEffect, useState } from "react";
import { FOCUS_RING_CLASS, TOUCH_TARGET_CLASS } from "@/components/admin-ui";
import { cn } from "@/components/admin-ui/cn";

// Wayfinding for a page's modules (two on Creation, three on Updation). The strip does not exist until the first
// module scrolls away — it is a way back, not chrome. Do not hide with
// `-translate-y-full`: the sticky+h-0 wrapper sits under PageHeader, so
// that translate parks the bar in the title margin. Tailwind v4
// `translate-y-*` also sets CSS `translate`, not `transform`, so
// `transition-[transform,opacity]` would jump it into the margin and
// then fade — a flash of the fake tabs (MESITA-1791). Fade opacity in
// place. Updation's step chips land on Deep Enrich's step rows (f-<key>).
// Crenup is two pages — Creation and Updation (MESITA-2083, MESITA-3934) —
// and each strip lists only its own page's modules. The first id is the gate.
export type CrenupView = "creation" | "uprich";

const STRIP_LINKS: Record<CrenupView, { id: string; label: string }[]> = {
  creation: [
    { id: "s-models", label: "Models" },
    { id: "s-create", label: "Create" },
  ],
  uprich: [
    { id: "s-fast-update", label: "Fast Update" },
    { id: "s-deep-update", label: "Deep Update" },
    { id: "s-enrich", label: "Deep Enrich" },
  ],
};

const STRIP_TITLE: Record<CrenupView, string> = {
  creation: "Creation",
  uprich: "Updation",
};

export function SectionStrip({ view }: { view: CrenupView }) {
  const LINKS = STRIP_LINKS[view];
  const [shown, setShown] = useState(false);
  const [here, setHere] = useState<string | null>(null);

  useEffect(() => {
    const first = document.getElementById(LINKS[0].id);
    if (!first) return;
    // `main` is the only scroller (AppShell). The viewport is the wrong
    // root: Models can still intersect the window while it has already
    // left the column, and the other way around on a tall header.
    const root = first.closest("main");
    const gate = new IntersectionObserver(
      ([e]) => setShown(!e.isIntersecting),
      { root, threshold: 0 },
    );
    gate.observe(first);

    const spy = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setHere(e.target.id);
      },
      { root, rootMargin: "-45% 0px -50% 0px" },
    );
    for (const l of LINKS) {
      const el = document.getElementById(l.id);
      if (el) spy.observe(el);
    }
    return () => {
      gate.disconnect();
      spy.disconnect();
    };
  }, [LINKS]);

  return (
    // STICKY, NOT FIXED. `fixed` resolves against the window, so this strip
    // used to lie across the whole viewport: under the mobile topbar (which
    // outranks it at z-30, hiding the strip outright) and over the desktop
    // rail. A zero-height sticky wrapper pins it to the top of the scrolling
    // main column instead — correct on both — while the bar inside stays
    // absolutely positioned so it still costs no layout height. Hide is
    // opacity, not a slide: translating up lands in the title margin. `-mx-*`
    // cancels the page gutters so it spans the column edge to edge, as before.
    <div className="sticky top-0 z-20 -mx-4 h-0 sm:-mx-6 lg:-mx-8">
      <nav
        aria-label="Sections"
        aria-hidden={!shown}
        inert={!shown}
        className={
          "border-border bg-card/90 absolute inset-x-0 top-0 border-b backdrop-blur transition-opacity " +
          (shown ? "" : "pointer-events-none opacity-0")
        }
      >
      <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none px-4 py-2 sm:px-6 lg:px-8">
        <span className="text-muted-foreground type-eyebrow mr-1.5 whitespace-nowrap">
          {STRIP_TITLE[view]}
        </span>
        {LINKS.map((l) => (
          <a
            key={l.id}
            href={`#${l.id}`}
            aria-current={here === l.id ? "true" : undefined}
            // A 44px hit area at phone width, the kit's ring for the keyboard;
            // the open section is the ink pill (primary is ink, §C).
            className={cn(
              "shrink-0 rounded-full px-3 py-1.5 text-sm whitespace-nowrap transition",
              FOCUS_RING_CLASS,
              TOUCH_TARGET_CLASS,
              here === l.id
                ? "bg-foreground text-background font-semibold"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {l.label}
          </a>
        ))}
      </div>
      </nav>
    </div>
  );
}
