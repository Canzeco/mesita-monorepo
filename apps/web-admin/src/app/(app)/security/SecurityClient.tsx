"use client";

// Settings › Etcetera (MESITA-5756; Genesis M3, point 24: "manual limits on
// specific actions in the app, to prevent abuse"). Every limit comes from
// admin-limits-list with its number, window and switch; one number or
// switch saves through admin-limit-set against the version the page read, and
// a 409 asks for a reload. The hits are not shown: a Settings page holds no
// logs (MESITA-7374). The Suspended
// guests and Closed tickets cards left (MESITA-7318): no waiter code closes a
// ticket any more (MESITA-5464), so nothing suspends a guest.

import { LimitsCard } from "./LimitsCard";
import type { Limits } from "./security-format";

export function SecurityClient({ initialLimits, limitsError }: { initialLimits: Limits | null; limitsError: string | null }) {
  return <LimitsCard initial={initialLimits} loadError={limitsError} />;
}
