"use client";

// Settings › Places' jump row (MESITA-7366): the page's four sections, in
// render order, as Discovery's row draws its own (the kit's class strings).
// A jump REPLACES the hash, so Back leaves the page in one press. The links
// are real anchors; only a plain left click is taken over.

import {
  FOCUS_RING_CLASS,
  JUMP_BAR_CLASS,
  JUMP_CHIP_CLASS,
  JUMP_CHIP_NUMBER_CLASS,
} from "@/components/admin-ui/classes";
import { PLACE_SETTINGS_SECTIONS } from "./nav";

export function JumpRow() {
  return (
    <nav aria-label="Place settings" className={`${JUMP_BAR_CLASS} z-30`}>
      <ol className="scrollbar-none -m-1 flex gap-2 overflow-x-auto p-1">
        {PLACE_SETTINGS_SECTIONS.map(({ id, label }, i) => (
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
