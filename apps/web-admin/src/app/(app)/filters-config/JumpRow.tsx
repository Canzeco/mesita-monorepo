"use client";

// Discovery's jump row (MESITA-4694): the Multiple Places bar (the same shell
// and numbered chips, from the kit's class strings) over the page's
// cards in render order: Feeds, Map, Search bars, Social, FAQs. One line
// that scrolls sideways at every width: the chips may not fit one line on a
// narrow pane, and a wrapped bar would be taller than the cards' scroll
// margin. z-30: the Feeds table's pinned header cell is z-20.
//
// A jump REPLACES the hash, so Back leaves the page in one press. The links
// are real anchors; only a plain left click is taken over.

import {
  FOCUS_RING_CLASS,
  JUMP_BAR_CLASS,
  JUMP_CHIP_CLASS,
  JUMP_CHIP_NUMBER_CLASS,
} from "@/components/admin-ui/classes";

const SECTIONS: readonly (readonly [string, string])[] = [
  ["s-feeds", "Feeds"],
  ["s-map", "Map"],
  // `s-name` is frozen: Crenup and Multiple Places link to it.
  ["s-name", "Search bars"],
  ["s-social", "Social"],
  // The page's last card (MESITA-7448).
  ["s-faqs", "FAQs"],
];

export function JumpRow() {
  return (
    <nav aria-label="Discovery sections" className={`${JUMP_BAR_CLASS} z-30`}>
      <ol className="scrollbar-none -m-ds-xs flex gap-ds-sm overflow-x-auto p-ds-xs">
        {SECTIONS.map(([id, label], i) => (
          <li key={id} className="shrink-0">
            <a
              href={`#${id}`}
              className={`${JUMP_CHIP_CLASS} ${FOCUS_RING_CLASS}`}
              onClick={(e) => {
                if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                e.preventDefault();
                location.replace(`#${id}`);
              }}
            >
              <span aria-hidden className={JUMP_CHIP_NUMBER_CLASS}>
                {i + 1}
              </span>
              {label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
