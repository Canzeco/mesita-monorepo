"use client";

import { Images, Play, Plus, Receipt, Sparkles, type LucideIcon } from "lucide-react";

import { usePlaceProfileT } from "../../i18n";
import { cn } from "../../lib/cn";

// The Menu tab: one card for SMART MENU (Pato, MESITA-7405: "better design
// for smart menu"; it was a book and one gray paragraph). A picture on top,
// three dishes each wearing what Smart Menu adds (a video, an order, a
// question to the AI); then the name with its Coming soon tag; then three
// short rows, the same three things in words. Nothing here is tapped.
// ABOUT MESITA, NEVER THE PLACE (Pato, MESITA-3415): what Mesita will launch,
// never that this place has no menu, and no dish or price of the place's.
// In the guest's language; "Smart Menu" stays English, a product name. The
// phone's MenuTab (menu-panel.tsx) is the same screen.
const DISHES: { dish: string; icon: LucideIcon; big?: boolean; filled?: boolean }[] = [
  { dish: "🌮", icon: Plus },
  { dish: "🍝", icon: Play, big: true, filled: true },
  { dish: "🍰", icon: Sparkles },
];

const ROWS = [
  { icon: Receipt, title: "smartMenuOrder", line: "smartMenuOrderLine" },
  { icon: Images, title: "smartMenuSee", line: "smartMenuSeeLine" },
  { icon: Sparkles, title: "smartMenuAsk", line: "smartMenuAskLine" },
] as const;

export function SoonScreen() {
  const t = usePlaceProfileT();
  return (
    <section className="border-border bg-card overflow-hidden rounded-xl border">
      <div aria-hidden className="bg-muted flex items-center justify-center gap-3.5 py-8">
        {DISHES.map(({ dish, icon: Glyph, big, filled }) => (
          <span
            key={dish}
            className={cn(
              "bg-card relative flex items-center justify-center rounded-xl leading-none shadow-sm select-none",
              big ? "h-[88px] w-[88px] text-[48px]" : "h-16 w-16 text-[34px]",
            )}
          >
            {dish}
            <span className="bg-foreground absolute -right-2 -bottom-2 flex h-7 w-7 items-center justify-center rounded-full text-white">
              <Glyph className="h-3.5 w-3.5" strokeWidth={2.5} fill={filled ? "currentColor" : "none"} />
            </span>
          </span>
        ))}
      </div>
      <div className="px-4 pt-4 pb-1">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-foreground text-lg leading-6 font-semibold tracking-tight">Smart Menu</h3>
          <span className="bg-muted text-foreground shrink-0 rounded-full px-2.5 py-1 text-xs leading-4 font-semibold">
            {t("smartMenuSoon")}
          </span>
        </div>
        <ul role="list" className="mt-2">
          {ROWS.map(({ icon: Glyph, title, line }, i) => (
            <li key={title} className={cn("flex items-center gap-3 py-3", i > 0 && "border-border border-t")}>
              <span className="bg-muted text-foreground flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
                <Glyph className="h-5 w-5" strokeWidth={2} aria-hidden />
              </span>
              <span className="min-w-0 flex-1 text-sm leading-5">
                <span className="text-foreground block font-semibold">{t(title)}</span>
                <span className="text-muted-foreground block">{t(line)}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
