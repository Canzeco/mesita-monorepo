import type { MouseEvent } from "react";

/** A click the page may answer itself: any other (a new tab, a new window, a
 *  download) is the browser's to follow the link. */
export function isPlainClick(e: MouseEvent): boolean {
  return (
    e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey
  );
}
