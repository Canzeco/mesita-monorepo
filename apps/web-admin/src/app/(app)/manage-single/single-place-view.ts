// Single Place › Find › what the page shows under the box, and a Create's note.

import type { BatchRowState } from "@/app/(app)/manage-multiple/StateIcon";
import type { PlaceLite } from "@/lib/places-types";
import type { FindResult } from "./find-results";

export type View =
  | { kind: "matches"; query: string; result: FindResult; variant: "search" | "catalogue" }
  // A Google Place ID Mesita does not hold yet. `google` is what Google says
  // about it (one Place-ID lookup, which consumes the Discovery › Map gate
  // like any other), so Create is informed; null when that lookup failed.
  | { kind: "absent"; googleId: string; google: PlaceLite | null; note: string | null };

export type Note = { state: BatchRowState; text: string };
