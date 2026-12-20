"use client";

import type { LucideIcon } from "lucide-react";
import { cn } from "../../lib/cn";
import {
  PLACE_EMPTY_ICON_CLASS,
  PLACE_SCREEN_TITLE_CLASS,
} from "../../lib/ui";

type PlaceEmptyScreenProps = {
  icon: LucideIcon;
  title: string;
  line?: string;
};

// A tab with nothing to show draws this one screen: a place with no
// reviews yet (MESITA-2682) and an empty Social. The place scale (MESITA-2636): a grey
// chip with an ink glyph, an Inter title, a 14px muted line. No next step.
export function PlaceEmptyScreen({ icon: Icon, title, line }: PlaceEmptyScreenProps) {
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <span className={PLACE_EMPTY_ICON_CLASS}>
        <Icon className="h-7 w-7" strokeWidth={2} aria-hidden />
      </span>
      <h3 className={cn(PLACE_SCREEN_TITLE_CLASS, "mt-4")}>{title}</h3>
      {line ? (
        <p className="text-muted-foreground mt-ds-xs max-w-[30ch] text-ds-subhead leading-relaxed">
          {line}
        </p>
      ) : null}
    </div>
  );
}
