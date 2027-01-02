import { Box } from "./place-detail/box";
import { PLACE_BODY_CLASS } from "../lib/ui";
import { cn } from "../lib/cn";

// The place's Presentation card. English only (Mesita core). Spanish TMS is
// later (MESITA-939) — do not show a second language here.
//
// Storage allows up to 2000 characters (MESITA-2739); the Description step
// writes ~1,500 (MESITA-2955). The web shows all of it at every width, with no
// Show more (Pato, MESITA-8269: "don't include the show more"), reversing
// MESITA-2958's six-line fold. The phone app keeps its own fold.

function formatAboutDisplay(text: string): string {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  const blankSplit = normalized
    .split(/\n\s*\n+/)
    .map((p) =>
      p
        .replace(/\n+/g, " ")
        .replace(/[ \t]+/g, " ")
        .trim(),
    )
    .filter(Boolean);
  if (blankSplit.length > 1) return blankSplit.join("\n\n");
  const soft = normalized
    .split(/\n+/)
    .map((p) => p.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean);
  return soft.length > 1 ? soft.join("\n\n") : normalized;
}

const HEADING = "Presentation";

export function AboutBox({ text, className }: { text: string; className?: string }) {
  const body = formatAboutDisplay(text);
  if (!body) return null;

  return (
    <Box title={HEADING} className={className}>
      {/* THE TEXT IN ITS OWN PANEL (Pato, MESITA-3435: "put presentation text
          inside another box"): a grey rounded panel inside the white card, as
          the photos and the map sit inside theirs. */}
      <div className="bg-muted flex flex-col rounded-ds-lg p-4" data-about-panel>
        <p className={cn(PLACE_BODY_CLASS, "whitespace-pre-wrap")}>{body}</p>
      </div>
    </Box>
  );
}
