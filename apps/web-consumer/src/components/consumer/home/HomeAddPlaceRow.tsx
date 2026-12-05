"use client";

import { Zap } from "lucide-react";
import { href } from "@/lib/routes/href";
import { useOpenPlaceHref } from "@/lib/use-open-place-href";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

/**
 * ADD A PLACE BETWEEN HOME'S BATCHES (Pato, 2026-11-30, MESITA-5257: "wrong
 * place to put add to mesita. those are the categories … when scrolling in
 * home, between each batch, add the add to mesita black box"): one slim
 * black row in Search's AddPlaceButton ink and words, after every batch of
 * ranked places. It left the Categories window (MESITA-5240). The whole row
 * is the button; it opens Add, biased to Home's point.
 */
export function HomeAddPlaceRow({
  at,
}: {
  at: { lat: number; lng: number } | null;
}) {
  const t = useT();
  const go = useOpenPlaceHref();
  const add = () => {
    const q = at
      ? `?${new URLSearchParams({ lat: String(at.lat), lng: String(at.lng) })}`
      : "";
    // ADD A PLACE SLIDES IN (Pato, 2026-11-30, MESITA-5297): a push like
    // Offers, from the right; it swapped in with no motion before.
    go(`${href("searchAdd")}${q}`, { motion: "drill" });
  };
  // HALF A PLACE CARD (Pato, 2026-11-30, MESITA-5286: "too tall and actually
  // annoying. make it half its height"): 4:1, half MESITA-5269's 2:1 box; the
  // words on the left, the pill on the right.
  return (
    <li className="list-none" data-home-add-place>
      <button
        type="button"
        onClick={add}
        aria-label="Add a place to Mesita"
        className="group bg-foreground text-paper focus-visible:ring-primary flex aspect-[4/1] w-full items-center justify-between gap-3 rounded-2xl pr-3 pl-5 text-left transition outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
      >
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-base leading-tight font-semibold">
            {t("home.addPlace.notYet")}
          </span>
          <span className="text-paper/70 line-clamp-2 text-sm leading-snug">
            {t("home.addPlace.aiBuilds")}
          </span>
        </span>
        <span className="bg-paper text-foreground flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition group-active:scale-[0.96]">
          <Zap aria-hidden className="h-4 w-4 fill-current" strokeWidth={2} />
          Add a place
        </span>
      </button>
    </li>
  );
}

/** The black bar itself, shared by Home's list and Search's results
 *  (MESITA-5258: "the result of the bottom must always be a black box add
 *  to mesita"). The whole bar is the button. */
export function AddPlaceBar({
  onAdd,
  className,
}: {
  onAdd: () => void;
  className?: string;
}) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onAdd}
      aria-label="Add a place to Mesita"
      className={cn(
        "group bg-foreground text-paper focus-visible:ring-primary flex h-14 w-full items-center justify-between gap-3 rounded-2xl pr-2.5 pl-5 text-left transition outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
        className,
      )}
    >
      <span className="truncate text-sm font-semibold">
        {t("home.addPlace.notYet")}
      </span>
      <span className="bg-paper text-foreground flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition group-active:scale-[0.96]">
        <Zap aria-hidden className="h-4 w-4 fill-current" strokeWidth={2} />
        Add a place
      </span>
    </button>
  );
}
