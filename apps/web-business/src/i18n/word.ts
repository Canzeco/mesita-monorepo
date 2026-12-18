// A short word read outside a component's render (MESITA-7426): a column
// list, a lib function, a server component's label. `word("common.label.when")`
// reads the same catalogs as useT(), in the language last drawn: I18nProvider
// and getServerT() set it as they render. A component that can call useT()
// calls useT().
//
// The server draws many owners' pages in one process, so a word here can, for
// one drawing, come in another owner's language. Use it for short labels only,
// which read the same English word in both languages unless an admin changed
// one; a sentence takes the caller's `t`. The browser always corrects itself.

import type { TFunction } from "i18next";
import { EN_T } from "./english";

let reader: TFunction = EN_T;

/** The `t` now on screen. */
export function readWordsWith(t: TFunction): void {
  reader = t;
}

export function word(key: string, values?: Record<string, unknown>): string {
  return reader(key, values ?? {});
}
